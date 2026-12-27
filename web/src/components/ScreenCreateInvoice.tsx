import { useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  computeMuxedDepositAddress,
  decodeMuxedBreakdown,
  formatStroopsToXlm,
  isValidAccountAddress,
  parseXlmToStroops,
  shortAddress,
} from "../lib/muxed";
import type { CreateInvoiceInput } from "../lib/escrow";
import type { DemoKeysState, DeployedConfig, Invoice, WalletMode } from "../lib/types";

interface ScreenCreateInvoiceProps {
  config: DeployedConfig;
  walletMode: WalletMode;
  activeAddress: string;
  demoKeys: DemoKeysState | null;
  nextInvoiceId: number;
  activeInvoice: Invoice | null;
  busy: boolean;
  onCreateInvoice: (input: CreateInvoiceInput) => Promise<void>;
  onGoToFunding: () => void;
}

interface DraftMilestone {
  id: string;
  title: string;
  xlm: string;
}

export function ScreenCreateInvoice({
  config,
  walletMode,
  activeAddress,
  demoKeys,
  nextInvoiceId,
  activeInvoice,
  busy,
  onCreateInvoice,
  onGoToFunding,
}: ScreenCreateInvoiceProps) {
  const defaultFreelancer = demoKeys?.freelancer.publicKey || (walletMode === "varial" ? activeAddress : "");
  const defaultClient = demoKeys?.client.publicKey || "";

  const [title, setTitle] = useState("Q1 Brand & Web Application Build");
  const [freelancer, setFreelancer] = useState(defaultFreelancer);
  const [client, setClient] = useState(defaultClient);
  const [assetLabel, setAssetLabel] = useState("XLM (Native SAC)");
  const [deliveryHours, setDeliveryHours] = useState("168"); // 7 days
  const [reviewMinutes, setReviewMinutes] = useState("60"); // 1 hour
  const [milestones, setMilestones] = useState<DraftMilestone[]>([
    { id: "m1", title: "Architecture & UI Specification", xlm: "150" },
    { id: "m2", title: "Core Build & Testnet Verification", xlm: "250" },
    { id: "m3", title: "Final Handover & Documentation", xlm: "100" },
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveFreelancer = freelancer || defaultFreelancer;
  const effectiveClient = client || defaultClient;

  const previewTotalStroops = useMemo(() => {
    let sum = 0n;
    for (const m of milestones) {
      try {
        sum += parseXlmToStroops(m.xlm);
      } catch {
        // ignore partial input while typing
      }
    }
    return sum;
  }, [milestones]);

  const previewWAddress = useMemo(() => {
    try {
      return computeMuxedDepositAddress(config.effectiveContractId, nextInvoiceId);
    } catch {
      return "";
    }
  }, [config.effectiveContractId, nextInvoiceId]);

  const displayInvoiceW = activeInvoice?.muxedDepositAddress || previewWAddress;
  const breakdown = useMemo(
    () => (displayInvoiceW ? decodeMuxedBreakdown(displayInvoiceW) : null),
    [displayInvoiceW]
  );

  const shareUrl = useMemo(() => {
    const id = activeInvoice ? activeInvoice.id : nextInvoiceId;
    if (typeof window === "undefined") return `/i/${id}`;
    return `${window.location.origin}/i/${id}`;
  }, [activeInvoice, nextInvoiceId]);

  function copyText(key: string, value: string) {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  function addMilestone() {
    if (milestones.length >= 10) return;
    setMilestones((prev) => [
      ...prev,
      { id: `m${Date.now()}`, title: `Milestone ${prev.length + 1}`, xlm: "50" },
    ]);
  }

  function removeMilestone(id: string) {
    if (milestones.length <= 1) return;
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  }

  function updateMilestone(id: string, patch: Partial<DraftMilestone>) {
    setMilestones((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const fAddr = effectiveFreelancer.trim();
    const cAddr = effectiveClient.trim();

    if (!isValidAccountAddress(fAddr)) {
      setFormError("Freelancer address must be a valid Stellar public key (G...). Enable Demo Keys to auto-fill.");
      return;
    }
    if (!isValidAccountAddress(cAddr)) {
      setFormError("Client address must be a valid Stellar public key (G...). Enable Demo Keys to auto-fill.");
      return;
    }
    if (fAddr === cAddr) {
      setFormError("Freelancer and Client addresses must be different accounts.");
      return;
    }
    if (milestones.length < 1 || milestones.length > 10) {
      setFormError("Contract requires between 1 and 10 milestones.");
      return;
    }

    const parsedMilestones: Array<{ title: string; amountStroops: bigint }> = [];
    for (const m of milestones) {
      try {
        const amt = parseXlmToStroops(m.xlm);
        if (amt <= 0n) {
          setFormError(`Milestone "${m.title || "Untitled"}" must be greater than 0 XLM.`);
          return;
        }
        parsedMilestones.push({ title: m.title.trim() || "Deliverable", amountStroops: amt });
      } catch (err) {
        setFormError(err instanceof Error ? err.message : "Invalid milestone amount.");
        return;
      }
    }

    const dHours = Number(deliveryHours);
    const rMins = Number(reviewMinutes);
    if (!Number.isFinite(dHours) || dHours <= 0) {
      setFormError("Delivery deadline must be in the future.");
      return;
    }
    if (!Number.isFinite(rMins) || rMins <= 0) {
      setFormError("Review window must be at least 1 minute.");
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    await onCreateInvoice({
      title: title.trim() || `Escrow Invoice #${nextInvoiceId}`,
      freelancer: fAddr,
      client: cAddr,
      token: config.tokenContractId,
      assetLabel,
      milestones: parsedMilestones,
      deliveryDeadline: nowSec + Math.round(dHours * 3600),
      reviewWindow: Math.round(rMins * 60),
    });
  }

  return (
    <section id="panel-create" role="tabpanel" aria-labelledby="tab-create" className="grid-24">
      <div className="panel col-span-main">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 01 &middot; create_invoice</p>
            <h2 className="section-h2">Create Milestone Escrow Invoice</h2>
          </div>
          <span className="badge badge-accent mono">Next ID: #{nextInvoiceId}</span>
        </div>

        <form className="panel-body form-stack" onSubmit={handleSubmit}>
          <div className="field">
            <label className="label" htmlFor="invoice-title">
              Project / Engagement Title
            </label>
            <input
              id="invoice-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. SaaS Frontend Architecture & Delivery"
              required
            />
          </div>

          <div className="field-row">
            <div className="field">
              <div className="row-between">
                <label className="label" htmlFor="freelancer-addr">
                  Freelancer Address (G...)
                </label>
                {demoKeys && (
                  <button
                    type="button"
                    className="caption"
                    style={{ background: "none", border: 0, cursor: "pointer", color: "var(--accent-primary)" }}
                    onClick={() => setFreelancer(demoKeys.freelancer.publicKey)}
                  >
                    Use Demo Freelancer
                  </button>
                )}
              </div>
              <input
                id="freelancer-addr"
                className="input input-mono"
                value={effectiveFreelancer}
                onChange={(e) => setFreelancer(e.target.value)}
                placeholder="G..."
                required
              />
            </div>

            <div className="field">
              <div className="row-between">
                <label className="label" htmlFor="client-addr">
                  Client Address (G...)
                </label>
                {demoKeys && (
                  <button
                    type="button"
                    className="caption"
                    style={{ background: "none", border: 0, cursor: "pointer", color: "var(--accent-primary)" }}
                    onClick={() => setClient(demoKeys.client.publicKey)}
                  >
                    Use Demo Client
                  </button>
                )}
              </div>
              <input
                id="client-addr"
                className="input input-mono"
                value={effectiveClient}
                onChange={(e) => setClient(e.target.value)}
                placeholder="G..."
                required
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="escrow-asset">
                Settlement Asset (Soroban SAC)
              </label>
              <select
                id="escrow-asset"
                className="select"
                value={assetLabel}
                onChange={(e) => setAssetLabel(e.target.value)}
              >
                <option value="XLM (Native SAC)">XLM — Native Stellar Asset Contract</option>
                <option value="TUSD (Test Asset)">TUSD — Testnet Settlement Asset</option>
              </select>
              <span className="hint mono">SAC: {shortAddress(config.tokenContractId, 8, 6)}</span>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="label" htmlFor="delivery-hours">
                  Delivery Deadline (hours)
                </label>
                <input
                  id="delivery-hours"
                  type="number"
                  min="1"
                  max="8760"
                  className="input input-mono"
                  value={deliveryHours}
                  onChange={(e) => setDeliveryHours(e.target.value)}
                />
                <span className="hint">Client refund guard window</span>
              </div>

              <div className="field">
                <label className="label" htmlFor="review-mins">
                  Review Window (minutes)
                </label>
                <input
                  id="review-mins"
                  type="number"
                  min="1"
                  max="43200"
                  className="input input-mono"
                  value={reviewMinutes}
                  onChange={(e) => setReviewMinutes(e.target.value)}
                />
                <span className="hint">Auto-claim timeout after submit</span>
              </div>
            </div>
          </div>

          <div className="stack-sm">
            <div className="row-between">
              <span className="label">Milestone Schedule (1–10 sequential milestones)</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={addMilestone}
                disabled={milestones.length >= 10}
              >
                + Add Milestone
              </button>
            </div>

            {milestones.map((m, idx) => (
              <div key={m.id} className="milestone-edit-row">
                <input
                  aria-label={`Milestone ${idx + 1} title`}
                  className="input"
                  value={m.title}
                  onChange={(e) => updateMilestone(m.id, { title: e.target.value })}
                  placeholder={`Milestone ${idx + 1} deliverable`}
                />
                <input
                  aria-label={`Milestone ${idx + 1} amount in XLM`}
                  className="input input-mono"
                  value={m.xlm}
                  onChange={(e) => updateMilestone(m.id, { xlm: e.target.value })}
                  placeholder="Amount (XLM)"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => removeMilestone(m.id)}
                  disabled={milestones.length <= 1}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          {formError && (
            <div className="callout callout-deny" role="alert">
              {formError}
            </div>
          )}

          <div className="subpanel row-between">
            <div>
              <div className="eyebrow">Total Escrow Obligation</div>
              <div className="metric-value">
                {formatStroopsToXlm(previewTotalStroops)} {assetLabel.split(" ")[0]}
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Creating Escrow..." : "Create Escrow & Generate W Address"}
            </button>
          </div>
        </form>
      </div>

      {/* Right Column: Protocol 30 W Muxed Deposit Address Card */}
      <div className="panel col-span-side">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Protocol 30 &middot; CAP-84 / SEP-23</p>
            <h2 className="subsection-h3">
              {activeInvoice ? `Invoice #${activeInvoice.id} Deposit Address` : `Next Invoice (#${nextInvoiceId}) Preview`}
            </h2>
          </div>
          <span className="badge badge-allow">W StrKey Valid</span>
        </div>

        <div className="panel-body stack-md">
          <p className="caption">
            Every invoice derives its own unique Protocol 30 muxed contract deposit address (<span className="mono">W...</span>)
            on the single Susu Escrow contract. Clients can fund via direct contract call or plain SAC transfer with zero memo required.
          </p>

          <div className="stack-sm">
            <span className="eyebrow">Muxed Contract Deposit Address (W...)</span>
            <div className="address-box">{displayInvoiceW}</div>
            <div className="row">
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                onClick={() => copyText("w", displayInvoiceW)}
              >
                {copiedKey === "w" ? "Copied W Address" : "Copy W Address"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => copyText("share", shareUrl)}
              >
                {copiedKey === "share" ? "Copied Share Link" : "Copy /i/ Link"}
              </button>
            </div>
          </div>

          {breakdown && (
            <div className="subpanel kv-list">
              <div className="kv-row">
                <span className="kv-label">Base Contract (C...)</span>
                <span className="kv-value mono">{shortAddress(breakdown.baseContractId, 8, 6)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">64-bit Muxed ID (to_muxed_id)</span>
                <span className="kv-value mono">{breakdown.muxedId}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">SDK Address Variant</span>
                <span className="kv-value mono">{breakdown.addressType}</span>
              </div>
              <div className="kv-row">
                <span className="kv-label">Shareable Invoice URL</span>
                <span className="kv-value mono">{shareUrl}</span>
              </div>
            </div>
          )}

          <div className="row-between">
            <div className="qr-card">
              <QRCodeSVG value={displayInvoiceW || "susu-escrow"} size={120} level="M" />
              <span className="caption mono">Scan W Deposit Address</span>
            </div>

            {activeInvoice && (
              <div className="stack-sm" style={{ flex: 1, minWidth: "160px" }}>
                <span className="eyebrow">Active Invoice Status</span>
                <span className="badge badge-accent">{activeInvoice.status}</span>
                <p className="caption">
                  Ready for client deposit matching and funding verification.
                </p>
                <button type="button" className="btn btn-primary btn-sm" onClick={onGoToFunding}>
                  Proceed to Funding &rarr;
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
