import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "/workspace/susu-escrow/qa-screenshots";
fs.mkdirSync(OUT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const h of handlers) h(msg.params);
      }
    });
  }

  on(method, fn) {
    const list = this.listeners.get(method) || [];
    list.push(fn);
    this.listeners.set(method, list);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("Eval exception: " + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

const preview = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
  cwd: "/workspace/susu-escrow/web",
  stdio: "ignore",
});

const chrome = spawn(
  "/usr/bin/google-chrome",
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--remote-debugging-port=9229",
    "--user-data-dir=/tmp/susu-chrome-qa-" + Date.now(),
    "about:blank",
  ],
  { stdio: "ignore" }
);

let client = null;
try {
  await Promise.all([
    waitForUrl("http://127.0.0.1:4173"),
    waitForUrl("http://127.0.0.1:9229/json/version"),
  ]);

  const targets = await (await fetch("http://127.0.0.1:9229/json/list")).json();
  const pageTarget = targets.find((t) => t.type === "page");
  if (!pageTarget) throw new Error("No Chrome page target found");

  client = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await client.ready;

  const consoleErrors = [];
  const pageErrors = [];
  const failed404s = [];

  await client.send("Runtime.enable");
  await client.send("Page.enable");
  await client.send("Network.enable");

  client.on("Runtime.consoleAPICalled", (p) => {
    if (p.type === "error") {
      consoleErrors.push(p.args.map((a) => a.value || a.description || "").join(" "));
    }
  });
  client.on("Runtime.exceptionThrown", (p) => {
    pageErrors.push(p.exceptionDetails?.text || JSON.stringify(p.exceptionDetails));
  });
  client.on("Network.responseReceived", (p) => {
    if (p.response.status === 404 && !p.response.url.includes("horizon-testnet.stellar.org/accounts/")) {
      failed404s.push(`${p.response.status} ${p.response.url}`);
    }
  });

  async function setViewport(width, height) {
    await client.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    });
    await sleep(200);
  }

  async function checkOverflow(label) {
    const metrics = await client.eval(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth
    })`);
    if (metrics.overflow) {
      throw new Error(`Horizontal overflow at ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
    }
    return metrics;
  }

  async function screenshot(filename) {
    const { data } = await client.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, "base64"));
  }

  // 1. Load app at 1440x900
  await setViewport(1440, 900);
  await client.send("Page.navigate", { url: "http://127.0.0.1:4173/" });
  await sleep(1200);

  const initialTitle = await client.eval("document.title");
  console.log("Title:", initialTitle);

  // 2. Click "Enable Demo Keys (Testnet)" and wait for Friendbot funding
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Enable Demo Keys"));
    if (!btn) throw new Error("Demo Keys button not found");
    btn.click();
  })()`);
  // Wait up to 15s for Friendbot funding to finish
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const done = await client.eval(`!document.body.innerText.includes("Funding Demo Keys...")`);
    if (done) break;
  }
  await sleep(400);
  const demoStatus = await client.eval(`document.querySelector(".wallet-toolbar")?.innerText || ""`);
  console.log("Wallet toolbar after Demo Keys:", demoStatus.replace(/\s+/g, " "));

  // 3. Submit Create Invoice form
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Create Escrow & Generate W Address"));
    if (!btn) throw new Error("Create Escrow submit button not found");
    btn.click();
  })()`);
  await sleep(600);

  const wAddress = await client.eval(`document.querySelector(".address-box")?.innerText?.trim() || ""`);
  console.log("Generated Protocol 30 W address:", wAddress);
  if (!wAddress.startsWith("W") || wAddress.length < 60) {
    throw new Error("Expected valid Protocol 30 W address, got: " + wAddress);
  }

  const results = { desktop: {}, mobile: {} };

  // Desktop 1440px check across all 5 screens
  results.desktop.create = await checkOverflow("1440 create");
  await screenshot("desktop-01-create.png");

  // Screen 02: Funding -> click Fund Escrow
  await client.eval(`document.getElementById("tab-funding").click()`);
  await sleep(500);
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Fund Escrow"));
    if (btn && !btn.disabled) btn.click();
  })()`);
  await sleep(500);
  results.desktop.funding = await checkOverflow("1440 funding");
  await screenshot("desktop-02-funding.png");

  // Screen 03: Milestones -> Submit M1, Approve M1, Submit M2
  await client.eval(`document.getElementById("tab-milestones").click()`);
  await sleep(400);
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Submit Deliverable"));
    if (btn) btn.click();
  })()`);
  await sleep(400);
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Approve & Release"));
    if (btn) btn.click();
  })()`);
  await sleep(400);
  await client.eval(`(() => {
    const btn = [...document.querySelectorAll("button")].find(b => b.textContent.includes("Submit Deliverable"));
    if (btn) btn.click();
  })()`);
  await sleep(400);
  results.desktop.milestones = await checkOverflow("1440 milestones");
  await screenshot("desktop-03-milestones.png");

  // Screen 04: Deadlines
  await client.eval(`document.getElementById("tab-deadlines").click()`);
  await sleep(400);
  results.desktop.deadlines = await checkOverflow("1440 deadlines");
  await screenshot("desktop-04-deadlines.png");

  // Screen 05: Explorer
  await client.eval(`document.getElementById("tab-explorer").click()`);
  await sleep(1200);
  results.desktop.explorer = await checkOverflow("1440 explorer");
  await screenshot("desktop-05-explorer.png");

  // Mobile 390x844 check across all 5 screens
  await setViewport(390, 844);
  for (const screen of ["create", "funding", "milestones", "deadlines", "explorer"]) {
    await client.eval(`document.getElementById("tab-${screen}").click()`);
    await sleep(350);
    results.mobile[screen] = await checkOverflow(`390 ${screen}`);
    if (screen === "create" || screen === "milestones") {
      await screenshot(`mobile-${screen}.png`);
    }
  }

  console.log("QA RESULTS:", JSON.stringify({
    overflowChecks: results,
    consoleErrors,
    pageErrors,
    failed404s,
  }, null, 2));

  if (consoleErrors.length || pageErrors.length || failed404s.length) {
    process.exitCode = 1;
  }
} finally {
  if (client) client.close();
  preview.kill("SIGTERM");
  chrome.kill("SIGTERM");
}
