import { spawn } from "node:child_process";
import fs from "node:fs";

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}/`;
const CONTRACT = "CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW";
const SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const OUT = "/workspace/susu-escrow/qa-screenshots";
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForUrl(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r.status;
    } catch {}
    await sleep(200);
  }
  throw new Error("Timed out waiting for " + url);
}

class Cdp {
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
        for (const h of this.listeners.get(msg.method) || []) h(msg.params);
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
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error("Eval exception: " + JSON.stringify(res.exceptionDetails));
    return res.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const preview = spawn("npx", ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
  cwd: "/workspace/susu-escrow/web",
  stdio: ["ignore", "pipe", "pipe"],
});
let previewLog = "";
preview.stdout.on("data", (d) => { previewLog += d.toString(); });
preview.stderr.on("data", (d) => { previewLog += d.toString(); });

const chromePort = 9333;
const chrome = spawn("google-chrome", [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--disable-dev-shm-usage",
  `--remote-debugging-port=${chromePort}`,
  "--user-data-dir=/tmp/susu-chrome-profile",
  "about:blank",
], { stdio: ["ignore", "pipe", "pipe"] });

const report = { http: {}, viewports: {}, consoleErrors: [], pageErrors: [], failedRequests: [], warnings: [] };
let client;

try {
  const homeStatus = await waitForUrl(BASE);
  const deployedRes = await fetch(BASE + "DEPLOYED.json");
  const deployed = await deployedRes.json();
  report.http = {
    index: homeStatus,
    deployedJson: deployedRes.status,
    deployedContentType: deployedRes.headers.get("content-type"),
    contractId: deployed.contractId,
    tokenContractId: deployed.tokenContractId,
    status: deployed.status,
    txCount: Array.isArray(deployed.transactions) ? deployed.transactions.length : 0,
    network: deployed.network,
  };

  await waitForUrl(`http://127.0.0.1:${chromePort}/json/version`);
  const targets = await (await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json();
  const page = targets.find((t) => t.type === "page") || targets[0];
  client = new Cdp(page.webSocketDebuggerUrl);
  await client.ready;
  await client.send("Runtime.enable");
  await client.send("Page.enable");
  await client.send("Network.enable");
  await client.send("Log.enable");

  client.on("Runtime.consoleAPICalled", (p) => {
    const text = (p.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
    if (p.type === "error") report.consoleErrors.push(text);
    else if (p.type === "warning") report.warnings.push(text.slice(0, 240));
  });
  client.on("Runtime.exceptionThrown", (p) => {
    report.pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "exception");
  });
  client.on("Log.entryAdded", (p) => {
    if (p.entry?.level === "error") report.consoleErrors.push(`[${p.entry.source}] ${p.entry.text} ${p.entry.url || ""}`.trim());
  });
  client.on("Network.responseReceived", (p) => {
    if (p.response && p.response.status >= 400) report.failedRequests.push(`${p.response.status} ${p.response.url}`);
  });
  client.on("Network.loadingFailed", (p) => {
    if (!p.canceled) report.failedRequests.push(`failed ${p.errorText} ${p.type || ""}`);
  });

  async function setViewport(width, height) {
    await client.send("Emulation.setDeviceMetricsOverride", {
      width, height, deviceScaleFactor: 1, mobile: width < 600,
    });
  }

  async function inspect(label) {
    return client.eval(`(() => {
      const doc = document.documentElement;
      const body = document.body;
      const text = body ? body.innerText : "";
      const html = doc ? doc.outerHTML : "";
      const links = [...document.querySelectorAll("a")].map(a => a.href);
      const proofRows = document.querySelectorAll("#deployment-proofs tbody tr").length;
      const proofHashes = [...document.querySelectorAll("#deployment-proofs a")].map(a => a.getAttribute("href") || "");
      return {
        title: document.title,
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        bodyScrollWidth: body ? body.scrollWidth : null,
        overflow: doc.scrollWidth > doc.clientWidth,
        hasContractId: text.includes(${JSON.stringify(CONTRACT)}) || html.includes(${JSON.stringify(CONTRACT)}) || links.some(h => h.includes(${JSON.stringify(CONTRACT)})),
        contractLink: links.find(h => h.includes(${JSON.stringify(CONTRACT)})) || null,
        pendingBadge: text.includes("Contract Pending"),
        liveBadgeText: (text.match(/[^\\n]*CB2O7L[^\\n]*/) || [null])[0],
        hasSac: html.includes(${JSON.stringify(SAC)}) || text.includes("CDLZFC3S"),
        proofRows,
        proofLinkCount: proofHashes.filter(h => h.includes("stellar.expert/explorer/testnet/tx/")).length,
        bodyChars: text.length,
        h1: document.querySelector("h1")?.textContent || null,
      };
    })()`);
  }

  async function shot(name) {
    const res = await client.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(`${OUT}/${name}`, Buffer.from(res.data, "base64"));
  }

  const screens = ["create", "funding", "milestones", "deadlines", "explorer"];

  for (const vp of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    await setViewport(vp.width, vp.height);
    await client.send("Page.navigate", { url: BASE });
    await sleep(2500);
    const perScreen = {};
    for (const screen of screens) {
      await client.eval(`document.getElementById("tab-${screen}")?.click()`);
      await sleep(screen === "explorer" ? 1500 : 500);
      perScreen[screen] = await inspect(`${vp.name} ${screen}`);
      if (screen === "create" || screen === "explorer") {
        await shot(`local-${vp.name}-${screen}.png`);
      }
    }
    report.viewports[vp.name] = { width: vp.width, height: vp.height, screens: perScreen };
  }
} catch (err) {
  report.fatal = String(err && err.stack || err);
  report.previewLog = previewLog;
} finally {
  if (client) client.close();
  preview.kill("SIGTERM");
  chrome.kill("SIGTERM");
  await sleep(500);
  try { preview.kill("SIGKILL"); } catch {}
  try { chrome.kill("SIGKILL"); } catch {}
}

console.log(JSON.stringify(report, null, 2));
