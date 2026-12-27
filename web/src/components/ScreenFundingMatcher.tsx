import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatStroopsToXlm, shortAddress } from "../lib/muxed";
import { pollMuxedDepositEvents } from "../lib/escrow";
import type { DeployedConfig, Invoice, MatchedDepositEvent } from "../lib/types";

interface ScreenFundingMatcherProps {
  config: DeployedConfig;
  invoice: Invoice | null;
  busy: boolean;
  onDirectFund: (invoice: Invoice) => Promise<void>;
  onMuxedTransfer: (invoice: Invoice) => Promise<void>;
  onMarkFunded: (invoice: Invoice) => Promise<void>;
  onGoToMilestones: () => void;
}

export function ScreenFundingMatcher({
  config,
  invoice,
  busy,
  onDirectFund,
  onMuxedTransfer,
  onMarkFunded,
  onGoToMilestones,
}: ScreenFundingMatcherProps) {
  const [checking, setChecking] = useState(false);
  const [autoPoll, setAutoPoll] = useState(false);
  const [latestLedger, setLatestLedger] = useState<number | null>(null);
  const [rpcReachable, setRpcReachable] = useState<boolean | null>(null);
  const [matchedEvents, setMatchedEvents] = useState<MatchedDepositEvent[]>([]);
  const [localMuxedSent, setLocalMuxedSent] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);

  async function runMatcherCheck() {
    if (!invoice) return;
    setChecking(true);
    try {
      const res = await pollMuxedDepositEvents(config, invoice);
      setLatestLedger(res.latestLedger);
      setRpcReachable(res.rpcReachable);
      setMatchedEvents(res.events);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    if (!invoice) return;
    void runMatcherCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id, config.isLiveContract]);

  useEffect(() => {
    if (!autoPoll || !invoice) return;
    const timer = window.setInterval(() => {
      void runMatcherCheck();
    }, 6000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPoll, invoice?.id]);

  if (!invoice) {
    return (
      <section id="panel-funding" role="tabpanel" aria-labelledby="tab-funding" className="panel">
        <div className="panel-body">
          <h2 className="section-h2">No Escrow Invoice Selected</h2>
          <p className="prose" style={{ marginTop: "var(--space-2)" }}>
            Create an escrow invoice on Screen 01 to inspect its Protocol 30 muxed deposit address and fund it.
          </p>
        </div>
      </section>
    );
  }

  const assetCode = invoice.assetLabel.split(" ")[0];
  const isFunded = invoice.status !== "Created";
  const hasSimulatedMuxed = Boolean(localMuxedSent[invoice.id]);

  async function handleMuxedTransferClick() {
    if (!invoice) return;
    await onMuxedTransfer(invoice);
    setLocalMuxedSent((prev) => ({ ...prev, [invoice.id]: true }));
    void runMatcherCheck();
  }

  return (
    <section id="panel-funding" role="tabpanel" aria-labelledby="tab-funding" className="grid-24">
      <div className="panel col-span-main">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 02 &middot; fund(id) / mark_funded(id)</p>
            <h2 className="section-h2">Client Funding &amp; Deposit Matcher</h2>
          </div>
          <span className={`badge ${isFunded ? "badge-allow" : "badge-confirm"}`}>
            {invoice.status}
          </span>
        </div>

        <div className="panel-body stack-md">
          <div className="subpanel kv-list">
            <div className="kv-row">
              <span className="kv-label">Invoice</span>
              <span className="kv-value">
                #{invoice.id} &mdash; {invoice.title}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Required Escrow Deposit</span>
              <span className="kv-value mono">
                {formatStroopsToXlm(invoice.totalStroops)} {assetCode}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Client Account</span>
              <span className="kv-value mono">{shortAddress(invoice.client, 8, 6)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Freelancer Account</span>
              <span className="kv-value mono">{shortAddress(invoice.freelancer, 8, 6)}</span>
            </div>
          </div>

          <div className="stack-sm">
            <span className="eyebrow">Option A &middot; Direct Contract Funding (Primary)</span>
            <p className="caption">
              Client invokes <span className="mono">fund({invoice.id})</span> directly. The Soroban contract pulls{" "}
              <span className="mono">
                {formatStroopsToXlm(invoice.totalStroops)} {assetCode}
              </span>{" "}
              via SAC transfer and locks all milestones immediately.
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || isFunded}
                onClick={() => void onDirectFund(invoice)}
              >
                {isFunded ? "Escrow Funded" : busy ? "Submitting..." : `Fund Escrow (${formatStroopsToXlm(invoice.totalStroops)} ${assetCode})`}
              </button>
              {isFunded && (
                <button type="button" className="btn btn-subtle" onClick={onGoToMilestones}>
                  Open Milestone Ledger &rarr;
                </button>
              )}
            </div>
          </div>

          <div className="stack-sm" style={{ paddingTop: "var(--space-4)", borderTop: "1px solid var(--border-hairline)" }}>
            <span className="eyebrow">Option B &middot; Protocol 30 Muxed Deposit (W... Address)</span>
            <p className="caption">
              Send a standard SAC <span className="mono">transfer</span> to this invoice&apos;s <span className="mono">W...</span> address.
              Soroban emits a transfer event with <span className="mono">to_muxed_id = {invoice.id}</span>, which the Deposit Matcher
              detects below before calling <span className="mono">mark_funded({invoice.id})</span>.
            </p>

            <div className="address-box">{invoice.muxedDepositAddress}</div>

            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(invoice.muxedDepositAddress).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? "Copied W Address" : "Copy W Address"}
              </button>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={busy || isFunded}
                onClick={() => void handleMuxedTransferClick()}
              >
                Send SAC Transfer to W Address
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || isFunded || (!hasSimulatedMuxed && matchedEvents.length === 0 && !config.isLiveContract)}
                onClick={() => void onMarkFunded(invoice)}
              >
                Reconcile: mark_funded({invoice.id})
              </button>
            </div>
          </div>

          {invoice.fundingTxHash && (
            <div className="callout callout-allow">
              <strong>Funding Recorded:</strong>{" "}
              {invoice.fundingTxHash.startsWith("sim_") ? (
                <span className="mono">{invoice.fundingTxHash} (Simulated)</span>
              ) : (
                <a
                  className="mono"
                  href={`https://stellar.expert/explorer/testnet/tx/${invoice.fundingTxHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {invoice.fundingTxHash}
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Live Soroban RPC Deposit Matcher */}
      <div className="panel col-span-side">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Live Soroban RPC &middot; getEvents</p>
            <h2 className="subsection-h3">Muxed Deposit Matcher</h2>
          </div>
          <span className={`badge ${rpcReachable ? "badge-allow" : "badge-confirm"}`}>
            {rpcReachable ? `Ledger #${latestLedger ?? "—"}` : "Checking RPC..."}
          </span>
        </div>

        <div className="panel-body stack-md">
          <div className="row-between">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void runMatcherCheck()}
              disabled={checking}
            >
              {checking ? "Querying RPC..." : "Check Deposits Now"}
            </button>
            <label className="row caption" style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoPoll}
                onChange={(e) => setAutoPoll(e.target.checked)}
              />
              Auto-poll (6s)
            </label>
          </div>

          <div className="subpanel kv-list">
            <div className="kv-row">
              <span className="kv-label">Expected to_muxed_id</span>
              <span className="kv-value mono">{invoice.id}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Matched On-Chain Events</span>
              <span className="kv-value mono">{matchedEvents.length}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Local Muxed Transfer Sent</span>
              <span className="kv-value">{hasSimulatedMuxed ? "Yes (Ready for mark_funded)" : "No"}</span>
            </div>
          </div>

          {matchedEvents.length > 0 ? (
            <div className="stack-sm">
              {matchedEvents.map((ev) => (
                <div key={ev.txHash} className="callout callout-allow">
                  <div className="mono">
                    +{formatStroopsToXlm(ev.amountStroops)} {assetCode} (to_muxed_id={ev.toMuxedId})
                  </div>
                  <div className="caption mono">
                    Ledger #{ev.ledger} &middot;{" "}
                    <a
                      href={`https://stellar.expert/explorer/testnet/tx/${ev.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortAddress(ev.txHash, 8, 8)}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="callout">
              {config.isLiveContract
                ? "Listening for SAC transfer events on Testnet matching this invoice's muxed ID."
                : "Testnet Soroban RPC is reachable. Live event matching activates automatically once DEPLOYED.json contains the deployed contract ID; meanwhile, use Option A or Send SAC Transfer to test the full flow."}
            </div>
          )}

          <div className="row" style={{ justifyContent: "center" }}>
            <div className="qr-card">
              <QRCodeSVG value={invoice.muxedDepositAddress} size={136} level="M" />
              <span className="caption mono">Invoice #{invoice.id} W... QR</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
