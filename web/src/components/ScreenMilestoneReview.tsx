import { useState } from "react";
import { formatStroopsToXlm } from "../lib/muxed";
import type { ActiveRole, Invoice, WalletMode } from "../lib/types";

interface ScreenMilestoneReviewProps {
  invoice: Invoice | null;
  walletMode: WalletMode;
  activeRole: ActiveRole;
  busy: boolean;
  onSubmitMilestone: (invoice: Invoice, index: number, deliverableNote: string) => Promise<void>;
  onApproveMilestone: (invoice: Invoice, index: number) => Promise<void>;
  onGoToDeadlines: () => void;
}

function formatUtcTimestamp(sec: number): string {
  if (!sec) return "—";
  return new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

export function ScreenMilestoneReview({
  invoice,
  walletMode,
  activeRole,
  busy,
  onSubmitMilestone,
  onApproveMilestone,
  onGoToDeadlines,
}: ScreenMilestoneReviewProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});

  if (!invoice) {
    return (
      <section id="panel-milestones" role="tabpanel" aria-labelledby="tab-milestones" className="panel">
        <div className="panel-body">
          <h2 className="section-h2">No Escrow Invoice Selected</h2>
          <p className="prose" style={{ marginTop: "var(--space-2)" }}>
            Create and fund an escrow invoice to manage sequential milestone submissions and releases.
          </p>
        </div>
      </section>
    );
  }

  const assetCode = invoice.assetLabel.split(" ")[0];
  const total = BigInt(invoice.totalStroops);
  const released = BigInt(invoice.releasedStroops);
  const remaining = total - released;
  const pct = total > 0n ? Number((released * 100n) / total) : 0;

  // Next sequential Pending milestone index
  const nextPendingIndex = invoice.milestones.findIndex((m) => m.status === "Pending");
  const hasSubmitted = invoice.milestones.some((m) => m.status === "Submitted");

  return (
    <section id="panel-milestones" role="tabpanel" aria-labelledby="tab-milestones" className="stack-lg">
      {/* Top 24-col Escrow Summary Metrics */}
      <div className="grid-24">
        <div className="metric-card col-span-quarter">
          <div className="eyebrow">Total Escrow</div>
          <div className="metric-value">
            {formatStroopsToXlm(total)} {assetCode}
          </div>
        </div>
        <div className="metric-card col-span-quarter">
          <div className="eyebrow">Released to Freelancer</div>
          <div className="metric-value">
            {formatStroopsToXlm(released)} {assetCode}
          </div>
        </div>
        <div className="metric-card col-span-quarter">
          <div className="eyebrow">Held Obligation</div>
          <div className="metric-value">
            {formatStroopsToXlm(remaining)} {assetCode}
          </div>
        </div>
        <div className="metric-card col-span-quarter">
          <div className="eyebrow">Escrow State</div>
          <div style={{ marginTop: "var(--space-2)" }} className="row">
            <span
              className={`badge ${
                invoice.status === "Completed"
                  ? "badge-allow"
                  : invoice.status === "Funded"
                    ? "badge-accent"
                    : invoice.status === "Refunded"
                      ? "badge-deny"
                      : "badge-confirm"
              }`}
            >
              {invoice.status}
            </span>
            <span className="caption mono">{pct}% released</span>
          </div>
        </div>
      </div>

      {/* Milestone Ledger Panel */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 03 &middot; submit_milestone / approve_milestone</p>
            <h2 className="section-h2">Milestone Review, Approval &amp; Release Ledger</h2>
          </div>
          <div className="row">
            {walletMode === "demo" && (
              <span className="badge badge-accent">
                Active Role: {activeRole === "freelancer" ? "Freelancer" : "Client"}
              </span>
            )}
            <button type="button" className="btn btn-sm" onClick={onGoToDeadlines}>
              Inspect Deadline Guards &rarr;
            </button>
          </div>
        </div>

        <div className="panel-body stack-md">
          <div className="stack-sm">
            <div className="row-between caption">
              <span>Release Progress — Invoice #{invoice.id} ({invoice.title})</span>
              <span className="mono">{pct}%</span>
            </div>
            <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>

          {invoice.status === "Created" && (
            <div className="callout callout-confirm">
              This invoice is still <strong>Created (Unfunded)</strong>. Fund the escrow on Screen 02 before submitting or releasing milestones.
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Milestone Deliverable</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Proof / Submitted (UTC)</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {invoice.milestones.map((m) => {
                  const noteKey = `${invoice.id}-${m.index}`;
                  const draftNote = notes[noteKey] ?? m.deliverableNote;
                  const canSubmit =
                    invoice.status === "Funded" &&
                    m.status === "Pending" &&
                    m.index === nextPendingIndex &&
                    !hasSubmitted;
                  const canApprove = invoice.status === "Funded" && m.status === "Submitted";

                  return (
                    <tr key={m.index}>
                      <td className="mono">M{m.index + 1}</td>
                      <td>
                        <strong>{m.title}</strong>
                        {canSubmit && (
                          <div style={{ marginTop: "var(--space-2)" }}>
                            <input
                              aria-label={`Deliverable proof for Milestone ${m.index + 1}`}
                              className="input"
                              value={draftNote}
                              onChange={(e) =>
                                setNotes((prev) => ({ ...prev, [noteKey]: e.target.value }))
                              }
                              placeholder="Commit hash, preview URL, or deliverable note"
                            />
                          </div>
                        )}
                      </td>
                      <td className="mono" style={{ whiteSpace: "nowrap" }}>
                        {formatStroopsToXlm(m.amountStroops)} {assetCode}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            m.status === "Released"
                              ? "badge-allow"
                              : m.status === "Submitted"
                                ? "badge-confirm"
                                : ""
                          }`}
                        >
                          {m.status}
                          {m.releasedBy === "auto" ? " (Auto)" : ""}
                        </span>
                      </td>
                      <td>
                        <div className="stack-sm">
                          <span className="caption">
                            {m.deliverableNote || (m.status === "Pending" ? "Awaiting submission" : "Deliverable submitted")}
                          </span>
                          <span className="hint mono">{formatUtcTimestamp(m.submittedAt)}</span>
                        </div>
                      </td>
                      <td>
                        {canSubmit && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() =>
                              void onSubmitMilestone(
                                invoice,
                                m.index,
                                draftNote.trim() || `Deliverable M${m.index + 1} completed`
                              )
                            }
                          >
                            Submit Deliverable
                          </button>
                        )}
                        {canApprove && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => void onApproveMilestone(invoice, m.index)}
                          >
                            Approve &amp; Release
                          </button>
                        )}
                        {!canSubmit && !canApprove && (
                          <span className="hint">
                            {m.status === "Released"
                              ? "Settled"
                              : m.status === "Pending"
                                ? "Sequential lock"
                                : "—"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
