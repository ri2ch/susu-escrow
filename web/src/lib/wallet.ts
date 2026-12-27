import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { DemoAccountInfo, DemoKeysState } from "./types";

const DEMO_STORAGE_KEY = "susu_escrow_demo_keys_v1";

interface VarialProvider {
  isConnected?: () => Promise<boolean | { isConnected: boolean }>;
  requestAccess?: () => Promise<string | { address?: string; publicKey?: string; error?: string }>;
  getAddress?: () => Promise<string | { address?: string; error?: string }>;
  getPublicKey?: () => Promise<string>;
  getNetwork?: () => Promise<string | { network?: string; networkPassphrase?: string }>;
  signTransaction?: (
    xdr: string,
    opts?: { network?: string; networkPassphrase?: string; address?: string }
  ) => Promise<string | { signedTxXdr?: string; signedXdr?: string; error?: string }>;
}

declare global {
  interface Window {
    varial?: VarialProvider;
    freighterApi?: VarialProvider;
    stellar?: VarialProvider;
  }
}

export function detectVarialProvider(): { provider: VarialProvider | null; label: string } {
  if (typeof window === "undefined") return { provider: null, label: "Varial" };
  if (window.varial) return { provider: window.varial, label: "Varial" };
  if (window.freighterApi) return { provider: window.freighterApi, label: "Varial (Freighter API)" };
  if (window.stellar) return { provider: window.stellar, label: "Stellar Wallet" };
  return { provider: null, label: "Varial" };
}

export async function connectVarialWallet(): Promise<{
  address: string;
  network: string;
  providerLabel: string;
}> {
  const { provider, label } = detectVarialProvider();
  if (!provider) {
    throw new Error(
      "Varial browser extension not detected. Install Varial (formerly Freighter) or use one-click Demo Keys (Testnet) for instant judge testing."
    );
  }

  let address = "";
  if (provider.requestAccess) {
    const res = await provider.requestAccess();
    if (typeof res === "string") address = res;
    else if (res?.error) throw new Error(res.error);
    else address = res?.address || res?.publicKey || "";
  } else if (provider.getAddress) {
    const res = await provider.getAddress();
    address = typeof res === "string" ? res : res?.address || "";
  } else if (provider.getPublicKey) {
    address = await provider.getPublicKey();
  }

  if (!address) {
    throw new Error("Wallet did not return a Stellar public key.");
  }

  let network = "TESTNET";
  if (provider.getNetwork) {
    try {
      const net = await provider.getNetwork();
      network = typeof net === "string" ? net : net?.network || "TESTNET";
    } catch {
      network = "TESTNET";
    }
  }

  return { address, network, providerLabel: label };
}

export async function signWithVarial(
  xdr: string,
  networkPassphrase: string,
  address?: string
): Promise<string> {
  const { provider } = detectVarialProvider();
  if (!provider || !provider.signTransaction) {
    throw new Error("Varial wallet is not available for signing.");
  }
  const result = await provider.signTransaction(xdr, {
    network: "TESTNET",
    networkPassphrase,
    address,
  });
  if (typeof result === "string") return result;
  if (result?.error) throw new Error(result.error);
  const signed = result?.signedTxXdr || result?.signedXdr;
  if (!signed) throw new Error("Varial wallet returned an empty signed XDR.");
  return signed;
}

export function signWithSecret(xdr: string, secret: string, networkPassphrase: string): string {
  const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
  const kp = Keypair.fromSecret(secret);
  tx.sign(kp);
  return tx.toXDR();
}

export function loadOrCreateDemoKeys(): DemoKeysState {
  try {
    const saved = localStorage.getItem(DEMO_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as { freelancerSecret?: string; clientSecret?: string };
      if (parsed.freelancerSecret && parsed.clientSecret) {
        const fk = Keypair.fromSecret(parsed.freelancerSecret);
        const ck = Keypair.fromSecret(parsed.clientSecret);
        return {
          freelancer: {
            publicKey: fk.publicKey(),
            secret: fk.secret(),
            xlmBalance: null,
            funded: false,
            fundingStatus: "idle",
          },
          client: {
            publicKey: ck.publicKey(),
            secret: ck.secret(),
            xlmBalance: null,
            funded: false,
            fundingStatus: "idle",
          },
        };
      }
    }
  } catch {
    // Regenerate fresh ephemeral keys
  }

  const fk = Keypair.random();
  const ck = Keypair.random();
  localStorage.setItem(
    DEMO_STORAGE_KEY,
    JSON.stringify({ freelancerSecret: fk.secret(), clientSecret: ck.secret() })
  );

  return {
    freelancer: {
      publicKey: fk.publicKey(),
      secret: fk.secret(),
      xlmBalance: null,
      funded: false,
      fundingStatus: "idle",
    },
    client: {
      publicKey: ck.publicKey(),
      secret: ck.secret(),
      xlmBalance: null,
      funded: false,
      fundingStatus: "idle",
    },
  };
}

export async function fetchHorizonBalance(
  publicKey: string,
  horizonUrl: string
): Promise<{ exists: boolean; xlmBalance: string | null }> {
  try {
    const res = await fetch(`${horizonUrl}/accounts/${publicKey}`);
    if (res.status === 404) {
      return { exists: false, xlmBalance: null };
    }
    if (!res.ok) {
      return { exists: false, xlmBalance: null };
    }
    const data = (await res.json()) as {
      balances?: Array<{ asset_type: string; balance: string }>;
    };
    const native = data.balances?.find((b) => b.asset_type === "native");
    return {
      exists: true,
      xlmBalance: native ? Number(native.balance).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00",
    };
  } catch {
    return { exists: false, xlmBalance: null };
  }
}

export async function fundWithFriendbot(
  account: DemoAccountInfo,
  horizonUrl: string
): Promise<DemoAccountInfo> {
  // Check if already funded first
  const existing = await fetchHorizonBalance(account.publicKey, horizonUrl);
  if (existing.exists) {
    return {
      ...account,
      funded: true,
      fundingStatus: "funded",
      xlmBalance: existing.xlmBalance,
      lastError: undefined,
    };
  }

  try {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(account.publicKey)}`);
    if (!res.ok) {
      const text = await res.text().catch(() => "Friendbot error");
      // 400 "createAccountAlreadyExist" still means funded
      if (text.includes("createAccountAlreadyExist")) {
        const after = await fetchHorizonBalance(account.publicKey, horizonUrl);
        return { ...account, funded: true, fundingStatus: "funded", xlmBalance: after.xlmBalance };
      }
      return {
        ...account,
        funded: false,
        fundingStatus: "error",
        lastError: `Friendbot returned HTTP ${res.status}`,
      };
    }
    const after = await fetchHorizonBalance(account.publicKey, horizonUrl);
    return {
      ...account,
      funded: after.exists,
      fundingStatus: after.exists ? "funded" : "error",
      xlmBalance: after.xlmBalance,
      lastError: after.exists ? undefined : "Funded, waiting for Horizon sync.",
    };
  } catch (err) {
    return {
      ...account,
      funded: false,
      fundingStatus: "error",
      lastError: err instanceof Error ? err.message : "Network error contacting Friendbot",
    };
  }
}
