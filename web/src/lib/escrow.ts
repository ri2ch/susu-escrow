import {
  Address,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { computeMuxedDepositAddress } from "./muxed";
import { signWithSecret, signWithVarial } from "./wallet";
import type {
  DeployedConfig,
  HorizonTxSummary,
  Invoice,
  MatchedDepositEvent,
  TxRecord,
  WalletMode,
} from "./types";

export interface SignerContext {
  mode: WalletMode;
  address: string;
  secret?: string;
}

export interface CreateInvoiceInput {
  title: string;
  freelancer: string;
  client: string;
  token: string;
  assetLabel: string;
  milestones: Array<{ title: string; amountStroops: bigint }>;
  deliveryDeadline: number;
  reviewWindow: number;
}

function makeSimHash(seed: string): string {
  // Deterministic 64-char hex-like label prefixed clearly for local simulation when contract is pending
  let h = 2166136261;
  const full = `${seed}-${Date.now()}-${Math.random()}`;
  for (let i = 0; i < full.length; i++) {
    h ^= full.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const part = Math.abs(h).toString(16).padStart(8, "0");
  return `sim_${part}_${Date.now().toString(16)}`;
}

async function submitSorobanOperation(
  config: DeployedConfig,
  signer: SignerContext,
  operation: xdr.Operation
): Promise<{ hash: string; ledger: number | null; returnValue: unknown }> {
  const server = new rpc.Server(config.sorobanRpcUrl);
  const account = await server.getAccount(signer.address);

  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Soroban simulation failed: ${sim.error}`);
  }

  const prepared = rpc.assembleTransaction(tx, sim).build();
  const unsignedXdr = prepared.toXDR();

  let signedXdr: string;
  if (signer.mode === "demo" && signer.secret) {
    signedXdr = signWithSecret(unsignedXdr, signer.secret, config.networkPassphrase);
  } else if (signer.mode === "varial") {
    signedXdr = await signWithVarial(unsignedXdr, config.networkPassphrase, signer.address);
  } else {
    throw new Error("Connect Varial wallet or enable Demo Keys before submitting transactions.");
  }

  const signedTx = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase);
  const sendRes = await server.sendTransaction(signedTx);
  if (sendRes.status === "ERROR") {
    throw new Error(`Transaction rejected by Soroban RPC: ${JSON.stringify(sendRes.errorResult || sendRes.status)}`);
  }

  const hash = sendRes.hash;
  for (let attempt = 0; attempt < 25; attempt++) {
    await new Promise((r) => setTimeout(r, 1500));
    const txRes = await server.getTransaction(hash);
    if (txRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      let decoded: unknown = null;
      if (txRes.returnValue) {
        try {
          decoded = scValToNative(txRes.returnValue);
        } catch {
          decoded = null;
        }
      }
      return { hash, ledger: txRes.ledger ?? null, returnValue: decoded };
    }
    if (txRes.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${hash} failed on-chain.`);
    }
  }

  return { hash, ledger: null, returnValue: null };
}

export async function executeCreateInvoice(
  config: DeployedConfig,
  signer: SignerContext,
  input: CreateInvoiceInput,
  nextLocalId: number
): Promise<{ invoice: Invoice; tx: TxRecord }> {
  const totalStroops = input.milestones.reduce((acc, m) => acc + m.amountStroops, 0n);
  const nowSec = Math.floor(Date.now() / 1000);

  if (config.isLiveContract && config.contractId) {
    const contract = new Contract(config.contractId);
    const op = contract.call(
      "create_invoice",
      Address.fromString(input.freelancer).toScVal(),
      Address.fromString(input.client).toScVal(),
      Address.fromString(input.token).toScVal(),
      nativeToScVal(
        input.milestones.map((m) => m.amountStroops),
        { type: "i128" }
      ),
      nativeToScVal(BigInt(input.deliveryDeadline), { type: "u64" }),
      nativeToScVal(BigInt(input.reviewWindow), { type: "u64" })
    );
    const res = await submitSorobanOperation(config, signer, op);
    const id = typeof res.returnValue === "bigint" || typeof res.returnValue === "number"
      ? Number(res.returnValue)
      : nextLocalId;
    const muxedDepositAddress = computeMuxedDepositAddress(config.contractId, id);

    const invoice: Invoice = {
      id,
      title: input.title,
      freelancer: input.freelancer,
      client: input.client,
      token: input.token,
      assetLabel: input.assetLabel,
      milestones: input.milestones.map((m, idx) => ({
        index: idx,
        title: m.title,
        amountStroops: m.amountStroops.toString(),
        status: "Pending",
        submittedAt: 0,
        deliverableNote: "",
      })),
      totalStroops: totalStroops.toString(),
      releasedStroops: "0",
      status: "Created",
      deliveryDeadline: input.deliveryDeadline,
      reviewWindow: input.reviewWindow,
      createdAt: nowSec,
      muxedDepositAddress,
      baseContractId: config.contractId,
      simulated: false,
    };

    const tx: TxRecord = {
      id: crypto.randomUUID(),
      hash: res.hash,
      ledger: res.ledger,
      operation: `create_invoice(#${id})`,
      invoiceId: id,
      actor: signer.address,
      status: "SUCCESS",
      timestamp: nowSec,
      note: `Created ${input.milestones.length} milestones`,
    };
    return { invoice, tx };
  }

  // Local simulation mode (when Forge's DEPLOYED.json is still pending)
  const id = nextLocalId;
  const muxedDepositAddress = computeMuxedDepositAddress(config.effectiveContractId, id);
  const invoice: Invoice = {
    id,
    title: input.title,
    freelancer: input.freelancer,
    client: input.client,
    token: input.token,
    assetLabel: input.assetLabel,
    milestones: input.milestones.map((m, idx) => ({
      index: idx,
      title: m.title,
      amountStroops: m.amountStroops.toString(),
      status: "Pending",
      submittedAt: 0,
      deliverableNote: "",
    })),
    totalStroops: totalStroops.toString(),
    releasedStroops: "0",
    status: "Created",
    deliveryDeadline: input.deliveryDeadline,
    reviewWindow: input.reviewWindow,
    createdAt: nowSec,
    muxedDepositAddress,
    baseContractId: config.effectiveContractId,
    simulated: true,
  };

  const tx: TxRecord = {
    id: crypto.randomUUID(),
    hash: makeSimHash(`create-${id}`),
    ledger: null,
    operation: `create_invoice(#${id})`,
    invoiceId: id,
    actor: signer.address || input.freelancer,
    status: "SIMULATED",
    timestamp: nowSec,
    note: "Simulated locally (awaiting DEPLOYED.json contract ID)",
  };
  return { invoice, tx };
}

export async function executeDirectFund(
  config: DeployedConfig,
  signer: SignerContext,
  invoice: Invoice
): Promise<{ tx: TxRecord }> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.isLiveContract && config.contractId && !invoice.simulated) {
    const contract = new Contract(config.contractId);
    const op = contract.call("fund", nativeToScVal(BigInt(invoice.id), { type: "u64" }));
    const res = await submitSorobanOperation(config, signer, op);
    return {
      tx: {
        id: crypto.randomUUID(),
        hash: res.hash,
        ledger: res.ledger,
        operation: `fund(#${invoice.id})`,
        invoiceId: invoice.id,
        actor: signer.address,
        status: "SUCCESS",
        timestamp: nowSec,
        note: "Direct escrow funding via fund(id)",
      },
    };
  }

  return {
    tx: {
      id: crypto.randomUUID(),
      hash: makeSimHash(`fund-${invoice.id}`),
      ledger: null,
      operation: `fund(#${invoice.id})`,
      invoiceId: invoice.id,
      actor: signer.address || invoice.client,
      status: "SIMULATED",
      timestamp: nowSec,
      note: "Simulated direct fund(id)",
    },
  };
}

export async function executeMuxedSacTransfer(
  config: DeployedConfig,
  signer: SignerContext,
  invoice: Invoice
): Promise<{ tx: TxRecord }> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.isLiveContract && config.contractId && !invoice.simulated) {
    const tokenContract = new Contract(invoice.token);
    const op = tokenContract.call(
      "transfer",
      Address.fromString(signer.address).toScVal(),
      Address.fromString(invoice.muxedDepositAddress).toScVal(),
      nativeToScVal(BigInt(invoice.totalStroops), { type: "i128" })
    );
    const res = await submitSorobanOperation(config, signer, op);
    return {
      tx: {
        id: crypto.randomUUID(),
        hash: res.hash,
        ledger: res.ledger,
        operation: `sac.transfer -> W(#${invoice.id})`,
        invoiceId: invoice.id,
        actor: signer.address,
        status: "SUCCESS",
        timestamp: nowSec,
        note: `Protocol 30 muxed deposit to ${invoice.muxedDepositAddress.slice(0, 10)}...`,
      },
    };
  }

  return {
    tx: {
      id: crypto.randomUUID(),
      hash: makeSimHash(`muxed-${invoice.id}`),
      ledger: null,
      operation: `sac.transfer -> W(#${invoice.id})`,
      invoiceId: invoice.id,
      actor: signer.address || invoice.client,
      status: "SIMULATED",
      timestamp: nowSec,
      note: "Simulated Protocol 30 SAC transfer to W... deposit address",
    },
  };
}

export async function executeMarkFunded(
  config: DeployedConfig,
  signer: SignerContext,
  invoice: Invoice
): Promise<{ tx: TxRecord }> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.isLiveContract && config.contractId && !invoice.simulated) {
    const contract = new Contract(config.contractId);
    const op = contract.call("mark_funded", nativeToScVal(BigInt(invoice.id), { type: "u64" }));
    const res = await submitSorobanOperation(config, signer, op);
    return {
      tx: {
        id: crypto.randomUUID(),
        hash: res.hash,
        ledger: res.ledger,
        operation: `mark_funded(#${invoice.id})`,
        invoiceId: invoice.id,
        actor: signer.address,
        status: "SUCCESS",
        timestamp: nowSec,
        note: "Reconciled muxed deposit on-chain",
      },
    };
  }

  return {
    tx: {
      id: crypto.randomUUID(),
      hash: makeSimHash(`mark-funded-${invoice.id}`),
      ledger: null,
      operation: `mark_funded(#${invoice.id})`,
      invoiceId: invoice.id,
      actor: signer.address || invoice.client,
      status: "SIMULATED",
      timestamp: nowSec,
      note: "Simulated mark_funded(id) after muxed deposit match",
    },
  };
}

export async function executeMilestoneAction(
  config: DeployedConfig,
  signer: SignerContext,
  invoice: Invoice,
  action: "submit_milestone" | "approve_milestone" | "claim_after_review",
  milestoneIndex: number
): Promise<{ tx: TxRecord }> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.isLiveContract && config.contractId && !invoice.simulated) {
    const contract = new Contract(config.contractId);
    const op = contract.call(
      action,
      nativeToScVal(BigInt(invoice.id), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" })
    );
    const res = await submitSorobanOperation(config, signer, op);
    return {
      tx: {
        id: crypto.randomUUID(),
        hash: res.hash,
        ledger: res.ledger,
        operation: `${action}(#${invoice.id}, m${milestoneIndex + 1})`,
        invoiceId: invoice.id,
        actor: signer.address,
        status: "SUCCESS",
        timestamp: nowSec,
      },
    };
  }

  return {
    tx: {
      id: crypto.randomUUID(),
      hash: makeSimHash(`${action}-${invoice.id}-${milestoneIndex}`),
      ledger: null,
      operation: `${action}(#${invoice.id}, m${milestoneIndex + 1})`,
      invoiceId: invoice.id,
      actor: signer.address || (action === "approve_milestone" ? invoice.client : invoice.freelancer),
      status: "SIMULATED",
      timestamp: nowSec,
      note: `Simulated ${action}`,
    },
  };
}

export async function executeRefundUnreleased(
  config: DeployedConfig,
  signer: SignerContext,
  invoice: Invoice
): Promise<{ tx: TxRecord }> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (config.isLiveContract && config.contractId && !invoice.simulated) {
    const contract = new Contract(config.contractId);
    const op = contract.call("refund_unreleased", nativeToScVal(BigInt(invoice.id), { type: "u64" }));
    const res = await submitSorobanOperation(config, signer, op);
    return {
      tx: {
        id: crypto.randomUUID(),
        hash: res.hash,
        ledger: res.ledger,
        operation: `refund_unreleased(#${invoice.id})`,
        invoiceId: invoice.id,
        actor: signer.address,
        status: "SUCCESS",
        timestamp: nowSec,
      },
    };
  }

  return {
    tx: {
      id: crypto.randomUUID(),
      hash: makeSimHash(`refund-${invoice.id}`),
      ledger: null,
      operation: `refund_unreleased(#${invoice.id})`,
      invoiceId: invoice.id,
      actor: signer.address || invoice.client,
      status: "SIMULATED",
      timestamp: nowSec,
      note: "Simulated refund_unreleased(id)",
    },
  };
}

/**
 * Queries Soroban Testnet RPC getEvents for SAC transfer events directed to the escrow contract
 * whose CAP-67 / CAP-84 value map carries to_muxed_id === invoiceId.
 */
export async function pollMuxedDepositEvents(
  config: DeployedConfig,
  invoice: Invoice
): Promise<{ events: MatchedDepositEvent[]; latestLedger: number | null; rpcReachable: boolean }> {
  try {
    const server = new rpc.Server(config.sorobanRpcUrl);
    const latest = await server.getLatestLedger();
    const startLedger = Math.max(1, latest.sequence - 5000);

    if (!config.isLiveContract || !config.contractId) {
      return { events: [], latestLedger: latest.sequence, rpcReachable: true };
    }

    const res = await server.getEvents({
      startLedger,
      filters: [
        {
          type: "contract",
          contractIds: [invoice.token],
          topics: [
            [
              nativeToScVal("transfer", { type: "symbol" }).toXDR("base64"),
              "*",
              Address.fromString(config.contractId).toScVal().toXDR("base64"),
              "*",
            ],
          ],
        },
      ],
      limit: 50,
    });

    const matched: MatchedDepositEvent[] = [];
    for (const ev of res.events || []) {
      try {
        const val = scValToNative(ev.value) as Record<string, unknown> | bigint;
        if (val && typeof val === "object" && "to_muxed_id" in val) {
          const muxId = String(val.to_muxed_id);
          if (muxId === String(invoice.id)) {
            const fromTopic = ev.topic?.[1] ? String(scValToNative(ev.topic[1])) : "unknown";
            const amount = "amount" in val ? String(val.amount) : invoice.totalStroops;
            matched.push({
              txHash: ev.txHash,
              ledger: ev.ledger,
              from: fromTopic,
              amountStroops: amount,
              toMuxedId: muxId,
              createdAt: ev.ledgerClosedAt,
            });
          }
        }
      } catch {
        // Ignore non-matching event shapes
      }
    }

    return { events: matched, latestLedger: latest.sequence, rpcReachable: true };
  } catch {
    return { events: [], latestLedger: null, rpcReachable: false };
  }
}

/**
 * Fetches live Testnet transactions for an account from Horizon Testnet.
 */
export async function fetchHorizonAccountTxs(
  horizonUrl: string,
  publicKey: string,
  limit = 10
): Promise<HorizonTxSummary[]> {
  if (!publicKey) return [];
  try {
    const res = await fetch(
      `${horizonUrl}/accounts/${encodeURIComponent(publicKey)}/transactions?order=desc&limit=${limit}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      _embedded?: {
        records?: Array<{
          hash: string;
          ledger: number;
          created_at: string;
          operation_count: number;
          successful: boolean;
          source_account: string;
          fee_charged: string;
        }>;
      };
    };
    return (data._embedded?.records || []).map((r) => ({
      hash: r.hash,
      ledger: r.ledger,
      createdAt: r.created_at,
      operationCount: r.operation_count,
      successful: r.successful,
      sourceAccount: r.source_account,
      feeCharged: r.fee_charged,
    }));
  } catch {
    return [];
  }
}
