import { useEffect, useState } from "react";
import { fetchHorizonAccountTxs } from "../lib/escrow";
import { shortAddress } from "../lib/muxed";
import type { DeployedConfig, HorizonTxSummary, TxRecord } from "../lib/types";

interface ScreenExplorerProps {
  config: DeployedConfig;
  txRecords: TxRecord[];
  activeAddress: string;
}

function formatUtc(sec: number): string {
  return new Date(sec * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

export function ScreenExplorer({ config, txRecords, activeAddress }: ScreenExplorerProps) {
  const [lookupAddr, setLookupAddr] = useState(activeAddress);
  const [horizonTxs, setHorizonTxs] = useState<HorizonTxSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const effectiveAddr = lookupAddr || activeAddress;

  async function refreshHorizon(addr: string) {
    if (!addr) {
      setHorizonTxs([]);
      return;
    }
    setLoading(true);
    try {
      const records = await fetchHorizonAccountTxs(config.horizonUrl, addr, 10);
      setHorizonTxs(records);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeAddress && !lookupAddr) {
      setLookupAddr(activeAddress);
    }
  }, [activeAddress, lookupAddr]);

  useEffect(() => {
    if (effectiveAddr) {
      void refreshHorizon(effectiveAddr);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveAddr, config.horizonUrl]);

  return (
    <section id="panel-explorer" role="tabpanel" aria-labelledby="tab-explorer" className="stack-lg">
      {/* Escrow Session Transaction Log */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 05A &middot; Susu Escrow Operations</p>
            <h2 className="section-h2">Escrow Transaction Log</h2>
          </div>
          {config.isLiveContract ? (
            <a
              className="btn btn-subtle btn-sm"
              href={`https://stellar.expert/explorer/testnet/contract/${config.contractId}`}
              target="_blank"
              rel="noreferrer"
            >
              View Contract on Stellar Expert ↗
            </a>
          ) : (
            <span className="badge badge-confirm">Awaiting DEPLOYED.json Contract ID</span>
          )}
        </div>

        <div className="panel-body">
          {txRecords.length === 0 ? (
            <div className="callout">
              No escrow operations recorded in this session yet. Create an invoice on Screen 01 or fund an escrow on Screen 02 to see transactions appear here.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Operation</th>
                    <th>Tx Hash</th>
                    <th>Ledger</th>
                    <th>Status</th>
                    <th>Timestamp (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {txRecords.map((tx) => {
                    const isSim = tx.status === "SIMULATED" || tx.hash.startsWith("sim_");
                    return (
                      <tr key={tx.id}>
                        <td>
                          <div className="mono">{tx.operation}</div>
                          {tx.note && <div className="hint">{tx.note}</div>}
                        </td>
                        <td className="mono">
                          {isSim ? (
                            <span>{tx.hash}</span>
                          ) : (
                            <a
                              href={`https://stellar.expert/explorer/testnet/tx/${tx.hash}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {shortAddress(tx.hash, 10, 8)} ↗
                            </a>
                          )}
                        </td>
                        <td className="mono">{tx.ledger ?? "—"}</td>
                        <td>
                          <span
                            className={`badge ${
                              tx.status === "SUCCESS"
                                ? "badge-allow"
                                : tx.status === "SIMULATED"
                                  ? "badge-confirm"
                                  : "badge-deny"
                            }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="mono" style={{ whiteSpace: "nowrap" }}>
                          {formatUtc(tx.timestamp)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Deployment proofs from DEPLOYED.json */}
      <div className="panel" id="deployment-proofs">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 05 &middot; Deployment Record</p>
            <h2 className="subsection-h3">Stellar Testnet Transaction Proofs</h2>
          </div>
          <span className="badge badge-allow">{config.transactions.length} recorded</span>
        </div>
        <div className="panel-body stack-md">
          <p className="hint">
            Contract{" "}
            <span className="mono">{config.contractId || "pending"}</span>
            {" · "}Native XLM SAC{" "}
            <span className="mono">{config.tokenContractId}</span>
            {config.deployedAt ? ` · Deployed ${config.deployedAt}` : ""}
          </p>
          {config.transactions.length === 0 ? (
            <div className="callout">No deployment transaction proofs are listed in DEPLOYED.json yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>Action</th>
                    <th>Tx Hash (Stellar Expert)</th>
                  </tr>
                </thead>
                <tbody>
                  {config.transactions.map((tx) => (
                    <tr key={tx.hash}>
                      <td>{tx.scenario}</td>
                      <td className="mono">{tx.action}</td>
                      <td className="mono">
                        <a href={tx.explorerUrl} target="_blank" rel="noreferrer">
                          {shortAddress(tx.hash, 10, 8)} ↗
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Live Stellar Testnet Horizon Explorer */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <p className="eyebrow">Screen 05B &middot; Live Horizon Testnet API</p>
            <h2 className="subsection-h3">Live Testnet Account Transactions</h2>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading || !effectiveAddr}
            onClick={() => void refreshHorizon(effectiveAddr)}
          >
            {loading ? "Querying Horizon..." : "Refresh Horizon"}
          </button>
        </div>

        <div className="panel-body stack-md">
          <div className="field">
            <label className="label" htmlFor="explorer-account">
              Stellar Testnet Account (G...)
            </label>
            <input
              id="explorer-account"
              className="input input-mono"
              value={effectiveAddr}
              onChange={(e) => setLookupAddr(e.target.value)}
              placeholder="Enable Demo Keys or enter any Testnet G... account"
            />
          </div>

          {horizonTxs.length === 0 ? (
            <div className="callout">
              {effectiveAddr
                ? "No Testnet transactions returned by Horizon yet for this account. Click Enable Demo Keys (Testnet) in the header to auto-fund real Testnet accounts via Friendbot and inspect their live funding transactions here."
                : "Enable Demo Keys (Testnet) or connect Varial to inspect real Stellar Testnet transactions."}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tx Hash (Stellar Expert)</th>
                    <th>Ledger</th>
                    <th>Ops</th>
                    <th>Fee (stroops)</th>
                    <th>Status</th>
                    <th>Closed At (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {horizonTxs.map((tx) => (
                    <tr key={tx.hash}>
                      <td className="mono">
                        <a
                          href={`https://stellar.expert/explorer/testnet/tx/${tx.hash}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {shortAddress(tx.hash, 10, 8)} ↗
                        </a>
                      </td>
                      <td className="mono">{tx.ledger}</td>
                      <td className="mono">{tx.operationCount}</td>
                      <td className="mono">{tx.feeCharged}</td>
                      <td>
                        <span className={`badge ${tx.successful ? "badge-allow" : "badge-deny"}`}>
                          {tx.successful ? "SUCCESS" : "FAILED"}
                        </span>
                      </td>
                      <td className="mono" style={{ whiteSpace: "nowrap" }}>
                        {tx.createdAt.replace("T", " ").replace("Z", " UTC")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
