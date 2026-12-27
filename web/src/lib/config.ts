import { Asset, StrKey } from "@stellar/stellar-sdk";
import type { DeployedConfig, TestnetProofTx } from "./types";

const DEFAULT_RPC = "https://soroban-testnet.stellar.org";
const DEFAULT_HORIZON = "https://horizon-testnet.stellar.org";
const DEFAULT_PASSPHRASE = "Test SDF Network ; September 2015";

// Deterministic valid preview Contract ID (32 bytes of 0x53 'S') used ONLY for Protocol 30 W address
// demonstration when Forge's DEPLOYED.json does not yet contain a live contractId.
const PREVIEW_CONTRACT_ID = StrKey.encodeContract(new Uint8Array(32).fill(0x53));

export function getNativeXlmSacId(passphrase = DEFAULT_PASSPHRASE): string {
  try {
    return Asset.native().contractId(passphrase);
  } catch {
    return "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
  }
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function readTransactions(raw: Record<string, unknown>): TestnetProofTx[] {
  if (!Array.isArray(raw.transactions)) return [];
  const proofs: TestnetProofTx[] = [];
  for (const item of raw.transactions) {
    const tx = asObject(item);
    if (!tx) continue;
    const hash = firstString(tx.hash).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) continue;
    const explorer = firstString(tx.explorerUrl, tx.explorer_url);
    proofs.push({
      action: firstString(tx.action),
      scenario: firstString(tx.scenario),
      hash,
      explorerUrl: explorer.startsWith("https://") ? explorer : `https://stellar.expert/explorer/testnet/tx/${hash}`,
    });
  }
  return proofs;
}

/**
 * Reads either the flat frontend schema written by scripts/sync-config.mjs
 * or the nested Workstream A deployment record (contract.contract_id, token.sac_contract_id, network.*).
 */
function normalizeDeployed(raw: Record<string, unknown>, fallback: DeployedConfig): DeployedConfig {
  const contract = asObject(raw.contract);
  const token = asObject(raw.token);
  const networkObj = asObject(raw.network);

  const rawContract = firstString(raw.contractId, raw.contract_id, contract?.contract_id, contract?.contractId, fallback.contractId);
  const passphrase =
    firstString(raw.networkPassphrase, raw.network_passphrase, networkObj?.passphrase, fallback.networkPassphrase) ||
    DEFAULT_PASSPHRASE;
  const rawToken = firstString(
    raw.tokenContractId,
    raw.token_contract_id,
    token?.sac_contract_id,
    token?.contract_id,
    fallback.tokenContractId,
  );
  const isLive = Boolean(rawContract && StrKey.isValidContract(rawContract));
  const networkName =
    typeof raw.network === "string" && raw.network.trim()
      ? raw.network.trim()
      : firstString(networkObj?.name) || "testnet";

  return {
    network: networkName,
    contractId: isLive ? rawContract : "",
    tokenContractId: rawToken && StrKey.isValidContract(rawToken) ? rawToken : getNativeXlmSacId(passphrase),
    sorobanRpcUrl: firstString(raw.sorobanRpcUrl, raw.rpc_url, networkObj?.rpc_url, fallback.sorobanRpcUrl) || DEFAULT_RPC,
    horizonUrl: firstString(raw.horizonUrl, raw.horizon_url, networkObj?.horizon_url, fallback.horizonUrl) || DEFAULT_HORIZON,
    networkPassphrase: passphrase,
    protocolVersion: Number(raw.protocolVersion || asObject(raw.toolchain)?.protocol || 30),
    deployedAt: firstString(raw.deployedAt, raw.deployed_at_utc, raw.deployed_at) || null,
    status: isLive ? "live" : "pending",
    isLiveContract: isLive,
    effectiveContractId: isLive ? rawContract : PREVIEW_CONTRACT_ID,
    transactions: readTransactions(raw),
    explorerContractUrl:
      firstString(raw.explorerContractUrl, networkObj?.explorer_contract_url) ||
      (isLive ? `https://stellar.expert/explorer/testnet/contract/${rawContract}` : ""),
  };
}

export function getDefaultConfig(): DeployedConfig {
  const envContract = (import.meta.env.VITE_CONTRACT_ID as string | undefined)?.trim() || "";
  const envToken = (import.meta.env.VITE_TOKEN_CONTRACT_ID as string | undefined)?.trim() || "";
  const passphrase = (import.meta.env.VITE_NETWORK_PASSPHRASE as string | undefined)?.trim() || DEFAULT_PASSPHRASE;
  const isLive = Boolean(envContract && StrKey.isValidContract(envContract));

  return {
    network: "testnet",
    contractId: isLive ? envContract : "",
    tokenContractId: envToken && StrKey.isValidContract(envToken) ? envToken : getNativeXlmSacId(passphrase),
    sorobanRpcUrl: (import.meta.env.VITE_SOROBAN_RPC_URL as string | undefined)?.trim() || DEFAULT_RPC,
    horizonUrl: (import.meta.env.VITE_HORIZON_URL as string | undefined)?.trim() || DEFAULT_HORIZON,
    networkPassphrase: passphrase,
    protocolVersion: 30,
    deployedAt: null,
    status: isLive ? "live" : "pending",
    isLiveContract: isLive,
    effectiveContractId: isLive ? envContract : PREVIEW_CONTRACT_ID,
    transactions: [],
    explorerContractUrl: isLive ? `https://stellar.expert/explorer/testnet/contract/${envContract}` : "",
  };
}

export async function loadDeployedConfig(): Promise<DeployedConfig> {
  const fallback = getDefaultConfig();
  try {
    const res = await fetch("/DEPLOYED.json", { cache: "no-store" });
    if (!res.ok) return fallback;
    const raw = (await res.json()) as Record<string, unknown>;
    return normalizeDeployed(raw, fallback);
  } catch {
    return fallback;
  }
}
