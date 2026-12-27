import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "..");
const repoDeployedPath = path.resolve(webDir, "..", "DEPLOYED.json");
const publicDir = path.resolve(webDir, "public");
const publicDeployedPath = path.resolve(publicDir, "DEPLOYED.json");

fs.mkdirSync(publicDir, { recursive: true });

const NATIVE_XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

const defaultConfig = {
  network: "testnet",
  contractId: "",
  tokenContractId: NATIVE_XLM_SAC,
  sorobanRpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  protocolVersion: 30,
  deployedAt: null,
  status: "pending",
  transactions: [],
};

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function normalizeTransactions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((tx) => tx && typeof tx === "object" && typeof tx.hash === "string" && /^[0-9a-f]{64}$/i.test(tx.hash))
    .map((tx) => ({
      action: typeof tx.action === "string" ? tx.action : "",
      scenario: typeof tx.scenario === "string" ? tx.scenario : "",
      hash: tx.hash.toLowerCase(),
      explorer_url:
        typeof tx.explorer_url === "string" && tx.explorer_url.startsWith("https://")
          ? tx.explorer_url
          : `https://stellar.expert/explorer/testnet/tx/${tx.hash.toLowerCase()}`,
    }));
}

/**
 * Accepts both the flat frontend schema and the nested Workstream A schema:
 *   contract.contract_id, token.sac_contract_id,
 *   network.{name,passphrase,rpc_url,horizon_url}, deployed_at_utc, transactions[]
 */
function normalize(parsed) {
  const contract = asObject(parsed.contract);
  const token = asObject(parsed.token);
  const networkObj = asObject(parsed.network);
  const toolchain = asObject(parsed.toolchain);
  const riskGate = asObject(parsed.risk_gate_protocol_30_muxed_w_addresses);

  const contractId = firstString(parsed.contractId, parsed.contract_id, contract?.contract_id, contract?.contractId);
  const tokenContractId =
    firstString(
      parsed.tokenContractId,
      parsed.token_contract_id,
      token?.sac_contract_id,
      token?.contract_id,
    ) || defaultConfig.tokenContractId;

  const networkName =
    typeof parsed.network === "string" && parsed.network.trim()
      ? parsed.network.trim()
      : firstString(networkObj?.name) || defaultConfig.network;

  const normalized = {
    network: networkName,
    contractId,
    tokenContractId,
    sorobanRpcUrl:
      firstString(parsed.sorobanRpcUrl, parsed.rpc_url, networkObj?.rpc_url) || defaultConfig.sorobanRpcUrl,
    horizonUrl:
      firstString(parsed.horizonUrl, parsed.horizon_url, networkObj?.horizon_url) || defaultConfig.horizonUrl,
    networkPassphrase:
      firstString(parsed.networkPassphrase, parsed.network_passphrase, networkObj?.passphrase) ||
      defaultConfig.networkPassphrase,
    protocolVersion: Number(parsed.protocolVersion || toolchain?.protocol || 30),
    deployedAt: firstString(parsed.deployedAt, parsed.deployed_at_utc, parsed.deployed_at) || null,
    status: contractId ? "live" : "pending",
    explorerContractUrl:
      firstString(parsed.explorerContractUrl, networkObj?.explorer_contract_url) ||
      (contractId ? `https://stellar.expert/explorer/testnet/contract/${contractId}` : ""),
    transactions: normalizeTransactions(parsed.transactions),
  };

  if (riskGate) {
    normalized.muxedDeposit = {
      verdict: firstString(riskGate.verdict),
      verifiedWAddress: firstString(riskGate.verified_w_address_invoice_2),
      verifiedSacMuxedTransferTx: firstString(riskGate.verified_sac_muxed_transfer_tx),
    };
  }

  if (parsed.verified_onchain_state && typeof parsed.verified_onchain_state === "object") {
    normalized.verifiedOnchainState = parsed.verified_onchain_state;
  }

  return normalized;
}

if (fs.existsSync(repoDeployedPath)) {
  try {
    const raw = fs.readFileSync(repoDeployedPath, "utf8");
    const parsed = JSON.parse(raw);
    const merged = normalize(parsed);
    fs.writeFileSync(publicDeployedPath, JSON.stringify(merged, null, 2) + "\n", "utf8");
    console.log(
      "[sync-config] Synced DEPLOYED.json from",
      repoDeployedPath,
      "-> status:",
      merged.status,
      "contractId:",
      merged.contractId || "(none)",
      "transactions:",
      merged.transactions.length,
    );
  } catch (err) {
    console.warn("[sync-config] Failed to parse repo DEPLOYED.json, writing defaults:", err.message);
    fs.writeFileSync(publicDeployedPath, JSON.stringify(defaultConfig, null, 2) + "\n", "utf8");
  }
} else {
  fs.writeFileSync(publicDeployedPath, JSON.stringify(defaultConfig, null, 2) + "\n", "utf8");
  console.log("[sync-config] No /workspace/susu-escrow/DEPLOYED.json found yet; wrote default pending config to public/DEPLOYED.json");
}
