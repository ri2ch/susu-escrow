import type { ActiveRole, DemoKeysState, DeployedConfig, ScreenId, WalletMode } from "../lib/types";
import { shortAddress } from "../lib/muxed";

interface HeaderProps {
  config: DeployedConfig;
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  walletMode: WalletMode;
  varialAddress: string;
  varialNetwork: string;
  varialError: string | null;
  activeRole: ActiveRole;
  onChangeRole: (role: ActiveRole) => void;
  demoKeys: DemoKeysState | null;
  demoBusy: boolean;
  onConnectVarial: () => void;
  onEnableDemoKeys: () => void;
  onDisconnect: () => void;
  onRefreshBalances: () => void;
}

const SCREENS: Array<{ id: ScreenId; index: string; label: string }> = [
  { id: "create", index: "01", label: "Create Escrow / Invoice" },
  { id: "funding", index: "02", label: "Client Funding & Matcher" },
  { id: "milestones", index: "03", label: "Milestone Review & Release" },
  { id: "deadlines", index: "04", label: "Auto-Claim & Refund Guard" },
  { id: "explorer", index: "05", label: "Testnet Tx Explorer" },
];

export function Header({
  config,
  activeScreen,
  onSelectScreen,
  walletMode,
  varialAddress,
  varialNetwork,
  varialError,
  activeRole,
  onChangeRole,
  demoKeys,
  demoBusy,
  onConnectVarial,
  onEnableDemoKeys,
  onDisconnect,
  onRefreshBalances,
}: HeaderProps) {
  const activeDemoAccount = demoKeys ? demoKeys[activeRole] : null;
  const activeAddress =
    walletMode === "varial"
      ? varialAddress
      : walletMode === "demo" && activeDemoAccount
        ? activeDemoAccount.publicKey
        : "";

  const networkMismatch =
    walletMode === "varial" &&
    varialNetwork &&
    !varialNetwork.toUpperCase().includes("TEST");

  return (
    <header className="site-header">
      <div className="container">
        <div className="header-top">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M5 7.5h14M5 12h10M5 16.5h14"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <circle cx="19" cy="12" r="2" fill="currentColor" />
              </svg>
            </div>
            <div>
              <div className="brand-title">Susu Escrow</div>
              <div className="brand-subtitle">
                Stellar Protocol 30 &middot; Soroban Milestone Escrow
              </div>
            </div>
          </div>

          <div className="wallet-toolbar" aria-label="Wallet and signer controls">
            {walletMode === "demo" && demoKeys && (
              <div className="segmented" role="group" aria-label="Active Demo Role">
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={activeRole === "freelancer"}
                  onClick={() => onChangeRole("freelancer")}
                >
                  Freelancer
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={activeRole === "client"}
                  onClick={() => onChangeRole("client")}
                >
                  Client
                </button>
              </div>
            )}

            {walletMode === "disconnected" ? (
              <>
                <button type="button" className="btn btn-sm" onClick={onConnectVarial}>
                  Connect Varial
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onEnableDemoKeys}
                  disabled={demoBusy}
                >
                  {demoBusy ? "Funding Demo Keys..." : "Enable Demo Keys (Testnet)"}
                </button>
              </>
            ) : (
              <>
                <span className="badge badge-accent mono" title={activeAddress}>
                  {walletMode === "demo" ? `Demo ${activeRole === "freelancer" ? "Freelancer" : "Client"}` : "Varial"}
                  {activeAddress ? ` · ${shortAddress(activeAddress, 4, 4)}` : ""}
                </span>
                {walletMode === "demo" && activeDemoAccount && (
                  <button
                    type="button"
                    className="btn btn-sm mono"
                    onClick={onRefreshBalances}
                    disabled={demoBusy}
                    title="Refresh live Horizon Testnet balance"
                  >
                    {activeDemoAccount.fundingStatus === "funding"
                      ? "Friendbot funding..."
                      : activeDemoAccount.xlmBalance !== null
                        ? `${activeDemoAccount.xlmBalance} XLM`
                        : "Check XLM"}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={onDisconnect}>
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Transparent Contract & Network Status Strip */}
      <div className="status-strip">
        <div className="container">
          <div className="status-strip-inner">
            <div className="status-strip-group">
              <span className="badge badge-allow">Testnet &middot; Protocol {config.protocolVersion}</span>
              {config.isLiveContract ? (
                <>
                  <span className="badge badge-allow">Live Soroban Contract</span>
                  <a
                    className="mono"
                    href={`https://stellar.expert/explorer/testnet/contract/${config.contractId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {shortAddress(config.contractId, 8, 6)}
                  </a>
                </>
              ) : (
                <span className="badge badge-confirm">
                  Contract Pending — Local Simulation + Live Testnet Friendbot Ready
                </span>
              )}
            </div>
            <div className="status-strip-group">
              <span className="caption mono">
                RPC: {config.sorobanRpcUrl.replace(/^https?:\/\//, "")}
              </span>
            </div>
          </div>

          {varialError && (
            <div className="callout callout-confirm" style={{ marginTop: "var(--space-2)" }} role="status">
              {varialError}
            </div>
          )}

          {networkMismatch && (
            <div className="callout callout-deny" style={{ marginTop: "var(--space-2)" }} role="alert">
              Connected wallet network is <strong>{varialNetwork}</strong>. Switch Varial to <strong>Testnet</strong> before signing.
            </div>
          )}
        </div>
      </div>

      {/* 5-Screen Navigation */}
      <div className="screen-nav-wrap">
        <div className="container">
          <nav className="screen-nav" role="tablist" aria-label="Susu Escrow workflow screens">
            {SCREENS.map((screen) => (
              <button
                key={screen.id}
                type="button"
                role="tab"
                id={`tab-${screen.id}`}
                aria-selected={activeScreen === screen.id}
                aria-controls={`panel-${screen.id}`}
                className="nav-tab"
                onClick={() => onSelectScreen(screen.id)}
              >
                <span className="nav-index">{screen.index}</span>
                <span>{screen.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
}
