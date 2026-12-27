import { useEffect, useMemo, useState } from "react";
import { Header } from "./components/Header";
import { ScreenCreateInvoice } from "./components/ScreenCreateInvoice";
import { ScreenFundingMatcher } from "./components/ScreenFundingMatcher";
import { ScreenMilestoneReview } from "./components/ScreenMilestoneReview";
import { ScreenDeadlineGuard } from "./components/ScreenDeadlineGuard";
import { ScreenExplorer } from "./components/ScreenExplorer";
import { getDefaultConfig, loadDeployedConfig } from "./lib/config";
import {
  executeCreateInvoice,
  executeDirectFund,
  executeMarkFunded,
  executeMilestoneAction,
  executeMuxedSacTransfer,
  executeRefundUnreleased,
  type CreateInvoiceInput,
  type SignerContext,
} from "./lib/escrow";
import {
  connectVarialWallet,
  fetchHorizonBalance,
  fundWithFriendbot,
  loadOrCreateDemoKeys,
} from "./lib/wallet";
import type {
  ActiveRole,
  DemoKeysState,
  DeployedConfig,
  Invoice,
  ScreenId,
  TxRecord,
  WalletMode,
} from "./lib/types";

const INVOICES_STORAGE_KEY = "susu_escrow_invoices_v1";
const TXS_STORAGE_KEY = "susu_escrow_txs_v1";

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function App() {
  const [config, setConfig] = useState<DeployedConfig>(() => getDefaultConfig());
  const [activeScreen, setActiveScreen] = useState<ScreenId>("create");

  // Wallet & Demo Keys State
  const [walletMode, setWalletMode] = useState<WalletMode>("disconnected");
  const [varialAddress, setVarialAddress] = useState("");
  const [varialNetwork, setVarialNetwork] = useState("TESTNET");
  const [varialError, setVarialError] = useState<string | null>(null);
  const [activeRole, setActiveRole] = useState<ActiveRole>("freelancer");
  const [demoKeys, setDemoKeys] = useState<DemoKeysState | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  // Invoices & Tx Log State
  const [invoices, setInvoices] = useState<Invoice[]>(() => loadStoredJson(INVOICES_STORAGE_KEY, []));
  const [txRecords, setTxRecords] = useState<TxRecord[]>(() => loadStoredJson(TXS_STORAGE_KEY, []));
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(() => {
    const match = window.location.pathname.match(/^\/i\/(\d+)/);
    if (match) return Number(match[1]);
    const stored = loadStoredJson<Invoice[]>(INVOICES_STORAGE_KEY, []);
    return stored.length > 0 ? stored[0].id : null;
  });

  const [actionBusy, setActionBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: "allow" | "confirm" | "deny"; text: string } | null>(null);

  useEffect(() => {
    void loadDeployedConfig().then((loaded) => setConfig(loaded));
  }, []);

  useEffect(() => {
    if (window.location.pathname.startsWith("/i/")) {
      setActiveScreen("funding");
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(INVOICES_STORAGE_KEY, JSON.stringify(invoices));
    } catch {
      // ignore quota errors
    }
  }, [invoices]);

  useEffect(() => {
    try {
      localStorage.setItem(TXS_STORAGE_KEY, JSON.stringify(txRecords));
    } catch {
      // ignore quota errors
    }
  }, [txRecords]);

  const activeAddress = useMemo(() => {
    if (walletMode === "varial") return varialAddress;
    if (walletMode === "demo" && demoKeys) return demoKeys[activeRole].publicKey;
    return "";
  }, [walletMode, varialAddress, demoKeys, activeRole]);

  const activeInvoice = useMemo(() => {
    if (selectedInvoiceId !== null) {
      const found = invoices.find((inv) => inv.id === selectedInvoiceId);
      if (found) return found;
    }
    return invoices[0] || null;
  }, [invoices, selectedInvoiceId]);

  const nextInvoiceId = useMemo(() => {
    if (invoices.length === 0) return 1001;
    return Math.max(...invoices.map((i) => i.id)) + 1;
  }, [invoices]);

  function getSignerContext(preferredRole?: ActiveRole): SignerContext {
    if (walletMode === "varial") {
      return { mode: "varial", address: varialAddress };
    }
    if (walletMode === "demo" && demoKeys) {
      const role = preferredRole || activeRole;
      return {
        mode: "demo",
        address: demoKeys[role].publicKey,
        secret: demoKeys[role].secret,
      };
    }
    return { mode: "disconnected", address: "" };
  }

  async function handleConnectVarial() {
    setVarialError(null);
    setBanner(null);
    try {
      const res = await connectVarialWallet();
      setVarialAddress(res.address);
      setVarialNetwork(res.network);
      setWalletMode("varial");
      setBanner({ kind: "allow", text: `Connected ${res.providerLabel} (${res.network}).` });
    } catch (err) {
      setVarialError(err instanceof Error ? err.message : "Could not connect Varial wallet.");
    }
  }

  async function handleEnableDemoKeys() {
    setVarialError(null);
    setBanner(null);
    setDemoBusy(true);
    const keys = loadOrCreateDemoKeys();
    setDemoKeys({
      freelancer: { ...keys.freelancer, fundingStatus: "funding" },
      client: { ...keys.client, fundingStatus: "funding" },
    });
    setWalletMode("demo");

    try {
      const [fundedFreelancer, fundedClient] = await Promise.all([
        fundWithFriendbot(keys.freelancer, config.horizonUrl),
        fundWithFriendbot(keys.client, config.horizonUrl),
      ]);
      setDemoKeys({ freelancer: fundedFreelancer, client: fundedClient });
      if (fundedFreelancer.funded && fundedClient.funded) {
        setBanner({
          kind: "allow",
          text: "Demo Keys enabled and funded on Stellar Testnet via Friendbot. Switch between Freelancer and Client roles in the header.",
        });
      } else {
        setBanner({
          kind: "confirm",
          text: "Demo Keys generated locally. Friendbot funding is syncing or rate-limited; click Check XLM in the header to refresh.",
        });
      }
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleRefreshBalances() {
    if (!demoKeys) return;
    setDemoBusy(true);
    try {
      const [fBal, cBal] = await Promise.all([
        fetchHorizonBalance(demoKeys.freelancer.publicKey, config.horizonUrl),
        fetchHorizonBalance(demoKeys.client.publicKey, config.horizonUrl),
      ]);
      setDemoKeys({
        freelancer: {
          ...demoKeys.freelancer,
          funded: fBal.exists,
          fundingStatus: fBal.exists ? "funded" : demoKeys.freelancer.fundingStatus,
          xlmBalance: fBal.xlmBalance,
        },
        client: {
          ...demoKeys.client,
          funded: cBal.exists,
          fundingStatus: cBal.exists ? "funded" : demoKeys.client.fundingStatus,
          xlmBalance: cBal.xlmBalance,
        },
      });
    } finally {
      setDemoBusy(false);
    }
  }

  function handleDisconnect() {
    setWalletMode("disconnected");
    setVarialAddress("");
    setVarialError(null);
  }

  function updateInvoice(id: number, updater: (inv: Invoice) => Invoice) {
    setInvoices((prev) => prev.map((inv) => (inv.id === id ? updater(inv) : inv)));
  }

  function recordTx(tx: TxRecord) {
    setTxRecords((prev) => [tx, ...prev]);
  }

  async function handleCreateInvoice(input: CreateInvoiceInput) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("freelancer");
      if (config.isLiveContract && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys before invoking the live Soroban contract.");
      }
      const { invoice, tx } = await executeCreateInvoice(config, signer, input, nextInvoiceId);
      setInvoices((prev) => [invoice, ...prev]);
      setSelectedInvoiceId(invoice.id);
      recordTx(tx);
      setBanner({
        kind: "allow",
        text: `Escrow Invoice #${invoice.id} created with Protocol 30 W deposit address ${invoice.muxedDepositAddress.slice(0, 12)}...`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Failed to create invoice." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDirectFund(invoice: Invoice) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("client");
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys (Client role) to fund.");
      }
      const { tx } = await executeDirectFund(config, signer, invoice);
      updateInvoice(invoice.id, (inv) => ({
        ...inv,
        status: "Funded",
        fundingTxHash: tx.hash,
        fundingMethod: "direct",
      }));
      recordTx(tx);
      setBanner({ kind: "allow", text: `Invoice #${invoice.id} funded via fund(${invoice.id}).` });
      void handleRefreshBalances();
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Funding failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMuxedTransfer(invoice: Invoice) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("client");
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys (Client role) to send SAC transfer.");
      }
      const { tx } = await executeMuxedSacTransfer(config, signer, invoice);
      recordTx(tx);
      setBanner({
        kind: "allow",
        text: `SAC transfer dispatched to Protocol 30 W address for Invoice #${invoice.id}. Click Reconcile: mark_funded(${invoice.id}) to lock escrow.`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Muxed transfer failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMarkFunded(invoice: Invoice) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("client");
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys to call mark_funded.");
      }
      const { tx } = await executeMarkFunded(config, signer, invoice);
      updateInvoice(invoice.id, (inv) => ({
        ...inv,
        status: "Funded",
        fundingTxHash: tx.hash,
        fundingMethod: "muxed",
      }));
      recordTx(tx);
      setBanner({
        kind: "allow",
        text: `Muxed deposit reconciled via mark_funded(${invoice.id}). Milestones are now active.`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "mark_funded failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSubmitMilestone(invoice: Invoice, index: number, deliverableNote: string) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("freelancer");
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys (Freelancer role) to submit.");
      }
      const { tx } = await executeMilestoneAction(config, signer, invoice, "submit_milestone", index);
      const nowSec = Math.floor(Date.now() / 1000);
      updateInvoice(invoice.id, (inv) => ({
        ...inv,
        milestones: inv.milestones.map((m) =>
          m.index === index
            ? { ...m, status: "Submitted", submittedAt: nowSec, deliverableNote }
            : m
        ),
      }));
      recordTx(tx);
      setBanner({
        kind: "allow",
        text: `Milestone M${index + 1} submitted. Client review window started.`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Submit milestone failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReleaseMilestone(
    invoice: Invoice,
    index: number,
    action: "approve_milestone" | "claim_after_review"
  ) {
    setActionBusy(true);
    setBanner(null);
    try {
      const role: ActiveRole = action === "approve_milestone" ? "client" : "freelancer";
      const signer = getSignerContext(role);
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys before signing.");
      }
      const { tx } = await executeMilestoneAction(config, signer, invoice, action, index);
      updateInvoice(invoice.id, (inv) => {
        const updated = inv.milestones.map((m) =>
          m.index === index
            ? {
                ...m,
                status: "Released" as const,
                releasedBy: action === "approve_milestone" ? ("client" as const) : ("auto" as const),
              }
            : m
        );
        const releasedSum = updated
          .filter((m) => m.status === "Released")
          .reduce((acc, m) => acc + BigInt(m.amountStroops), 0n);
        const allReleased = updated.every((m) => m.status === "Released");
        return {
          ...inv,
          milestones: updated,
          releasedStroops: releasedSum.toString(),
          status: allReleased ? "Completed" : inv.status,
        };
      });
      recordTx(tx);
      setBanner({
        kind: "allow",
        text:
          action === "approve_milestone"
            ? `Milestone M${index + 1} approved and released to freelancer.`
            : `Milestone M${index + 1} auto-claimed after review timeout.`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Release failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRefundUnreleased(invoice: Invoice) {
    setActionBusy(true);
    setBanner(null);
    try {
      const signer = getSignerContext("client");
      if (config.isLiveContract && !invoice.simulated && signer.mode === "disconnected") {
        throw new Error("Connect Varial or enable Demo Keys (Client role) to refund.");
      }
      const { tx } = await executeRefundUnreleased(config, signer, invoice);
      updateInvoice(invoice.id, (inv) => ({ ...inv, status: "Refunded" }));
      recordTx(tx);
      setBanner({
        kind: "allow",
        text: `Unreleased escrow balance refunded to client for Invoice #${invoice.id}.`,
      });
    } catch (err) {
      setBanner({ kind: "deny", text: err instanceof Error ? err.message : "Refund failed." });
    } finally {
      setActionBusy(false);
    }
  }

  function handleSimulateFastForwardReview(invoice: Invoice) {
    const past = Math.floor(Date.now() / 1000) - invoice.reviewWindow - 5;
    updateInvoice(invoice.id, (inv) => ({
      ...inv,
      milestones: inv.milestones.map((m) =>
        m.status === "Submitted" ? { ...m, submittedAt: past } : m
      ),
    }));
    setBanner({
      kind: "confirm",
      text: "Simulation helper: review window timestamp shifted into the past so you can test Auto-Claim.",
    });
  }

  function handleSimulateFastForwardDeadline(invoice: Invoice) {
    const past = Math.floor(Date.now() / 1000) - 60;
    updateInvoice(invoice.id, (inv) => ({
      ...inv,
      deliveryDeadline: past,
    }));
    setBanner({
      kind: "confirm",
      text: "Simulation helper: delivery deadline shifted into the past so you can test Refund Guard.",
    });
  }

  return (
    <div className="app-shell">
      <Header
        config={config}
        activeScreen={activeScreen}
        onSelectScreen={setActiveScreen}
        walletMode={walletMode}
        varialAddress={varialAddress}
        varialNetwork={varialNetwork}
        varialError={varialError}
        activeRole={activeRole}
        onChangeRole={setActiveRole}
        demoKeys={demoKeys}
        demoBusy={demoBusy}
        onConnectVarial={() => void handleConnectVarial()}
        onEnableDemoKeys={() => void handleEnableDemoKeys()}
        onDisconnect={handleDisconnect}
        onRefreshBalances={() => void handleRefreshBalances()}
      />

      <main className="main-content">
        <div className="container">
          <div className="workspace-intro">
            <div className="stack-sm">
              <p className="eyebrow">One Contract, One Deposit Address Per Invoice</p>
              <h1 className="display-h1">Susu Escrow Workspace</h1>
            </div>

            {invoices.length > 0 && (
              <div className="invoice-switcher">
                <label className="caption" htmlFor="active-invoice-select">
                  Active Escrow:
                </label>
                <select
                  id="active-invoice-select"
                  className="select invoice-select"
                  value={activeInvoice?.id ?? ""}
                  onChange={(e) => setSelectedInvoiceId(Number(e.target.value))}
                >
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      #{inv.id} — {inv.title} ({inv.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {banner && (
            <div
              className={`callout callout-${banner.kind}`}
              style={{ marginBottom: "var(--space-6)" }}
              role={banner.kind === "deny" ? "alert" : "status"}
            >
              {banner.text}
            </div>
          )}

          {activeScreen === "create" && (
            <ScreenCreateInvoice
              config={config}
              walletMode={walletMode}
              activeAddress={activeAddress}
              demoKeys={demoKeys}
              nextInvoiceId={nextInvoiceId}
              activeInvoice={activeInvoice}
              busy={actionBusy}
              onCreateInvoice={handleCreateInvoice}
              onGoToFunding={() => setActiveScreen("funding")}
            />
          )}

          {activeScreen === "funding" && (
            <ScreenFundingMatcher
              config={config}
              invoice={activeInvoice}
              busy={actionBusy}
              onDirectFund={handleDirectFund}
              onMuxedTransfer={handleMuxedTransfer}
              onMarkFunded={handleMarkFunded}
              onGoToMilestones={() => setActiveScreen("milestones")}
            />
          )}

          {activeScreen === "milestones" && (
            <ScreenMilestoneReview
              invoice={activeInvoice}
              walletMode={walletMode}
              activeRole={activeRole}
              busy={actionBusy}
              onSubmitMilestone={handleSubmitMilestone}
              onApproveMilestone={(inv, idx) => handleReleaseMilestone(inv, idx, "approve_milestone")}
              onGoToDeadlines={() => setActiveScreen("deadlines")}
            />
          )}

          {activeScreen === "deadlines" && (
            <ScreenDeadlineGuard
              config={config}
              invoice={activeInvoice}
              busy={actionBusy}
              onAutoClaim={(inv, idx) => handleReleaseMilestone(inv, idx, "claim_after_review")}
              onRefundUnreleased={handleRefundUnreleased}
              onSimulateFastForwardReview={handleSimulateFastForwardReview}
              onSimulateFastForwardDeadline={handleSimulateFastForwardDeadline}
            />
          )}

          {activeScreen === "explorer" && (
            <ScreenExplorer
              config={config}
              txRecords={txRecords}
              activeAddress={activeAddress}
            />
          )}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div>
            <strong>Susu Escrow</strong> &middot; Built for freelancers and agencies in Ghana and across Africa on Stellar Testnet (Protocol 30).
          </div>
          <div className="mono">
            @stellar/stellar-sdk 17.5.0 &middot; Mobile Money off-ramp out of scope (Testnet XLM/SAC settlement).
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
