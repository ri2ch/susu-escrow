import { useEffect, useState } from "react";
import { formatStroopsToXlm } from "../lib/muxed";
import type { DeployedConfig, Invoice } from "../lib/types";

interface ScreenDeadlineGuardProps {
  config: DeployedConfig;
  invoice: Invoice | null;
  busy: boolean;
  onAutoClaim: (invoice: Invoice, milestoneIndex: number) => Promise<void>;
  onRefundUnreleased: (invoice: Invoice) => Promise<void>;
  onSimulateFastForwardReview: (invoice: Invoice) => void;
  onSimulateFastForwardDeadline: (invoice: Invoice) => void;
}

function formatCountdown(secondsRemaining: number): string {
  if (secondsRemaining <= 0) return "00d 00h 00m 00s (Elapsed)";
  const d = Math.floor(secondsRemaining / 86400);
  const h = Math.floor((secondsRemaining % 86400) / 3600);
  const m = Math.floor((secondsRemaining % 3600) / 60);
  const s = Math.floor(secondsRemaining % 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d)}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

function formatUtc(sec: number): string {
  if (!sec) return "—";
  return new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

export function ScreenDeadlineGuard({
  config,
  invoice,
  busy,
  onAutoClaim,
  onRefundUnreleased,
  onSimulateFastForwardReview,
  onSimulateFastForwardDeadline,
}: ScreenDeadlineGuardProps) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!invoice) {
    return (
      <section id="panel-deadlines" role="tabpanel" aria-labelledby="tab-deadlines" className="panel">
        <div className="panel-body">
          <h2 className="section-h2">No Escrow Invoice Selected</h2>
          <p className="prose" style={{ marginTop: "var(--space-2)" }}>
            Create an escrow invoice to inspect its ledger-time Auto-Claim and Refund Deadline Guards.
          </p>
        </div>
      </section>
    );
  }

  const assetCode = invoice.assetLabel.split(" ")[0];
  const submittedMilestone = invoice.milestones.find((m) => m.status === "Submitted") || null;
  const nextUnreleased = invoice.milestones.find((m) => m.status !== "Released") || null;

  const autoClaimAt = submittedMilestone ? submittedMilestone.submittedAt + invoice.reviewWindow : 0;
  const reviewRemaining = submittedMilestone ? autoClaimAt - nowSec : 0;
  const autoClaimEligible =
    invoice.status === "Funded" && Boolean(submittedMilestone) && nowSec >= autoClaimAt;

  const deliveryRemaining = invoice.deliveryDeadline - nowSec;
  const nextIsPending = nextUnreleased?.status === "Pending";
  const refundEligible =
    invoice.status === "Funded" && nowSec > invoice.deliveryDeadline && Boolean(nextIsPending);

  const unreleasedStroops = BigInt(invoice.totalStroops) - BigInt(invoice.releasedStroops);

  return (
    <section id="panel-deadlines" role="tabpanel" aria-labelledby="tab-deadlines" className="grid-24">
      {/* Guard 1: Freelancer Auto-Claim */}
      <div className="panel col-span-half">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 04A &middot; claim_after_review(id, index)</p>
            <h2 className="subsection-h3">Freelancer Auto-Claim Guard</h2>
          </div>
          <span
            className={`badge ${
              autoClaimEligible ? "badge-allow" : submittedMilestone ? "badge-confirm" : ""
            }`}
          >
            {autoClaimEligible
              ? "Eligible to Auto-Claim"
              : submittedMilestone
                ? "Review Window Active"
                : "No Submitted Milestone"}
          </span>
        </div>

        <div className="panel-body stack-md">
          <p className="caption">
            Protects freelancers from silent clients. Once a milestone is submitted, the client has{" "}
            <strong className="mono">{Math.round(invoice.reviewWindow / 60)} min</strong> to review. If the
            review window elapses on-chain (<span className="mono">now &gt;= submitted_at + review_window</span>),
            the freelancer can release the milestone permissionlessly.
          </p>

          <div className="subpanel kv-list">
            <div className="kv-row">
              <span className="kv-label">Submitted Milestone</span>
              <span className="kv-value">
                {submittedMilestone ? `M${submittedMilestone.index + 1}: ${submittedMilestone.title}` : "None"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Claimable Amount</span>
              <span className="kv-value mono">
                {submittedMilestone ? `${formatStroopsToXlm(submittedMilestone.amountStroops)} ${assetCode}` : "—"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Review Window Unlocks (UTC)</span>
              <span className="kv-value mono">{submittedMilestone ? formatUtc(autoClaimAt) : "—"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Countdown</span>
              <span className="kv-value mono">
                {submittedMilestone ? formatCountdown(reviewRemaining) : "Awaiting submission"}
              </span>
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !autoClaimEligible || !submittedMilestone}
              onClick={() =>
                submittedMilestone && void onAutoClaim(invoice, submittedMilestone.index)
              }
            >
              Auto-Claim After Review Timeout
            </button>

            {!config.isLiveContract && invoice.simulated && submittedMilestone && !autoClaimEligible && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSimulateFastForwardReview(invoice)}
              >
                Simulate Timeout Elapsed
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Guard 2: Client Refund Deadline */}
      <div className="panel col-span-half">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 04B &middot; refund_unreleased(id)</p>
            <h2 className="subsection-h3">Client Refund Deadline Guard</h2>
          </div>
          <span
            className={`badge ${
              refundEligible ? "badge-deny" : invoice.status === "Refunded" ? "badge-deny" : "badge-confirm"
            }`}
          >
            {invoice.status === "Refunded"
              ? "Refunded"
              : refundEligible
                ? "Refund Eligible"
                : "Locked Until Deadline"}
          </span>
        </div>

        <div className="panel-body stack-md">
          <p className="caption">
            Protects clients if delivery stalls. Allowed only when{" "}
            <span className="mono">now &gt; delivery_deadline</span> AND the next unreleased milestone is still{" "}
            <strong>Pending</strong>. Any already-submitted milestone is protected from clawback.
          </p>

          <div className="subpanel kv-list">
            <div className="kv-row">
              <span className="kv-label">Delivery Deadline (UTC)</span>
              <span className="kv-value mono">{formatUtc(invoice.deliveryDeadline)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Time Remaining</span>
              <span className="kv-value mono">{formatCountdown(deliveryRemaining)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Next Unreleased Milestone</span>
              <span className="kv-value">
                {nextUnreleased
                  ? `M${nextUnreleased.index + 1} (${nextUnreleased.status})`
                  : "All milestones released"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-label">Refundable Balance (total &minus; released)</span>
              <span className="kv-value mono">
                {formatStroopsToXlm(unreleasedStroops)} {assetCode}
              </span>
            </div>
          </div>

          {nextUnreleased?.status === "Submitted" && (
            <div className="callout callout-confirm">
              Refund guard is blocked because Milestone M{nextUnreleased.index + 1} is already{" "}
              <strong>Submitted</strong>. Approve it on Screen 03 or allow the review window to conclude.
            </div>
          )}

          <div className="row">
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy || !refundEligible}
              onClick={() => void onRefundUnreleased(invoice)}
            >
              Refund Unreleased Funds ({formatStroopsToXlm(unreleasedStroops)} {assetCode})
            </button>

            {!config.isLiveContract && invoice.simulated && invoice.status === "Funded" && nextIsPending && !refundEligible && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSimulateFastForwardDeadline(invoice)}
              >
                Simulate Deadline Passed
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Ledger Clock Strip */}
      <div className="panel col-full">
        <div className="panel-body row-between">
          <div>
            <span className="eyebrow">UTC Reference Clock (Soroban ledger().timestamp() seconds)</span>
            <div className="mono" style={{ fontSize: "0.9375rem", marginTop: "var(--space-1)" }}>
              {formatUtc(nowSec)} &middot; Unix {nowSec}
            </div>
          </div>
          <span className="caption">
            All contract timestamps use <span className="mono">u64</span> whole-second ledger timestamps per Protocol 30 spec.
          </span>
        </div>
      </div>
    </section>
  );
}
