export type InvoiceStatus = "Created" | "Funded" | "Completed" | "Refunded" | "Cancelled";

export type MilestoneStatus = "Pending" | "Submitted" | "Released";

export type ActiveRole = "freelancer" | "client";

export type WalletMode = "disconnected" | "varial" | "demo";

export type ScreenId = "create" | "funding" | "milestones" | "deadlines" | "explorer";

export interface Milestone {
  index: number;
  title: string;
  /** Amount in stroops (1 XLM = 10_000_000 stroops) */
  amountStroops: string;
  status: MilestoneStatus;
  submittedAt: number; // unix seconds, 0 if not submitted
  deliverableNote: string;
  releasedBy?: "client" | "auto";
}

export interface Invoice {
  id: number;
  title: string;
  freelancer: string;
  client: string;
  token: string;
  assetLabel: string;
  milestones: Milestone[];
  totalStroops: string;
  releasedStroops: string;
  status: InvoiceStatus;
  deliveryDeadline: number; // unix seconds
  reviewWindow: number; // seconds
  createdAt: number; // unix seconds
  muxedDepositAddress: string;
  baseContractId: string;
  fundingTxHash?: string;
  fundingMethod?: "direct" | "muxed";
  simulated: boolean;
}

export interface TxRecord {
  id: string;
  hash: string;
  ledger: number | null;
  operation: string;
  invoiceId: number | null;
  actor: string;
  status: "SUCCESS" | "SIMULATED" | "PENDING" | "FAILED";
  timestamp: number; // unix seconds
  note?: string;
}

export interface HorizonTxSummary {
  hash: string;
  ledger: number;
  createdAt: string;
  operationCount: number;
  successful: boolean;
  sourceAccount: string;
  feeCharged: string;
}

export interface TestnetProofTx {
  action: string;
  scenario: string;
  hash: string;
  explorerUrl: string;
}

export interface DeployedConfig {
  network: string;
  contractId: string;
  tokenContractId: string;
  sorobanRpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  protocolVersion: number;
  deployedAt: string | null;
  status: "live" | "pending";
  isLiveContract: boolean;
  /** Valid deterministic C... contract ID used strictly for Protocol 30 W-address encoding preview when contractId is pending */
  effectiveContractId: string;
  /** Real Stellar Testnet transaction proofs copied from the deployment record. */
  transactions: TestnetProofTx[];
  explorerContractUrl: string;
}

export interface DemoAccountInfo {
  publicKey: string;
  secret: string;
  xlmBalance: string | null;
  funded: boolean;
  fundingStatus: "idle" | "funding" | "funded" | "error";
  lastError?: string;
}

export interface DemoKeysState {
  freelancer: DemoAccountInfo;
  client: DemoAccountInfo;
}

export interface MatchedDepositEvent {
  txHash: string;
  ledger: number;
  from: string;
  amountStroops: string;
  toMuxedId: string;
  createdAt: string;
}
