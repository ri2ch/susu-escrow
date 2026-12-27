import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW",
  }
} as const

export type Status = {tag: "Created", values: void} | {tag: "Funded", values: void} | {tag: "Completed", values: void} | {tag: "Refunded", values: void} | {tag: "Cancelled", values: void};


export interface Invoice {
  client: string;
  created_at: u64;
  delivery_deadline: u64;
  freelancer: string;
  id: u64;
  milestones: Array<Milestone>;
  released: i128;
  review_window: u64;
  status: Status;
  token: string;
  total: i128;
}


export interface Milestone {
  amount: i128;
  status: MilestoneStatus;
  submitted_at: u64;
}

export type MilestoneStatus = {tag: "Pending", values: void} | {tag: "Submitted", values: void} | {tag: "Released", values: void};

export const Errors = {
  1: {message:"InvalidMilestones"},
  2: {message:"InvalidDeadline"},
  3: {message:"InvalidReviewWindow"},
  4: {message:"SameParty"},
  5: {message:"InvoiceNotFound"},
  6: {message:"InvalidStatus"},
  7: {message:"InvalidMilestoneIndex"},
  8: {message:"MilestoneNotNext"},
  9: {message:"InvalidMilestoneStatus"},
  10: {message:"ReviewWindowNotElapsed"},
  11: {message:"DeadlineNotPassed"},
  12: {message:"SubmittedMilestoneProtected"},
  13: {message:"InsufficientContractBalance"},
  14: {message:"NothingToRefund"}
}







export interface Client {
  /**
   * Construct and simulate a fund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Direct funding path: pulls total invoice funds from client into the contract.
   */
  fund: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a cancel transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Freelancer cancels an unfunded (Created) invoice.
   */
  cancel: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_invoice transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * View: fetch an invoice by ID.
   */
  get_invoice: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Invoice>>>

  /**
   * Construct and simulate a mark_funded transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Muxed deposit confirmation path: after the client sends funds via SAC transfer
   * to this invoice's Protocol 30 W... muxed contract address, verifies that the
   * contract's token balance covers existing obligations plus this invoice's total,
   * then locks the obligation and marks the invoice Funded.
   */
  mark_funded: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a obligations transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * View: total unreleased obligations across all funded invoices.
   */
  obligations: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a list_invoices transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * View: list invoice IDs where `user` is either the freelancer or the client.
   */
  list_invoices: ({user}: {user: string}, options?: MethodOptions) => Promise<AssembledTransaction<Array<u64>>>

  /**
   * Construct and simulate a create_invoice transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Creates a new milestone escrow invoice.
   * Returns the sequential invoice ID (starting at 1), which also serves as
   * the 64-bit muxed ID for deriving this invoice's Protocol 30 W... deposit address.
   */
  create_invoice: ({freelancer, client, token, milestones, delivery_deadline, review_window}: {freelancer: string, client: string, token: string, milestones: Array<i128>, delivery_deadline: u64, review_window: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a obligations_for transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * View: unreleased obligations for a specific token SAC address.
   */
  obligations_for: ({token}: {token: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a submit_milestone transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Freelancer marks the next sequential Pending milestone as Submitted.
   */
  submit_milestone: ({id, index}: {id: u64, index: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a approve_milestone transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Client approves a Submitted milestone, releasing its payout to the freelancer.
   */
  approve_milestone: ({id, index}: {id: u64, index: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a get_invoice_count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * View: total number of invoices created.
   */
  get_invoice_count: (options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a refund_unreleased transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Client refunds all unreleased funds if the delivery deadline has passed
   * and the next unreleased milestone has NOT been submitted.
   */
  refund_unreleased: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a claim_after_review transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Freelancer auto-claims a Submitted milestone once the review window has elapsed.
   */
  claim_after_review: ({id, index}: {id: u64, index: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAAAAAE1EaXJlY3QgZnVuZGluZyBwYXRoOiBwdWxscyB0b3RhbCBpbnZvaWNlIGZ1bmRzIGZyb20gY2xpZW50IGludG8gdGhlIGNvbnRyYWN0LgAAAAAAAARmdW5kAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAADFGcmVlbGFuY2VyIGNhbmNlbHMgYW4gdW5mdW5kZWQgKENyZWF0ZWQpIGludm9pY2UuAAAAAAAABmNhbmNlbAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAB1WaWV3OiBmZXRjaCBhbiBpbnZvaWNlIGJ5IElELgAAAAAAAAtnZXRfaW52b2ljZQAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPpAAAH0AAAAAdJbnZvaWNlAAAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAASNNdXhlZCBkZXBvc2l0IGNvbmZpcm1hdGlvbiBwYXRoOiBhZnRlciB0aGUgY2xpZW50IHNlbmRzIGZ1bmRzIHZpYSBTQUMgdHJhbnNmZXIKdG8gdGhpcyBpbnZvaWNlJ3MgUHJvdG9jb2wgMzAgVy4uLiBtdXhlZCBjb250cmFjdCBhZGRyZXNzLCB2ZXJpZmllcyB0aGF0IHRoZQpjb250cmFjdCdzIHRva2VuIGJhbGFuY2UgY292ZXJzIGV4aXN0aW5nIG9ibGlnYXRpb25zIHBsdXMgdGhpcyBpbnZvaWNlJ3MgdG90YWwsCnRoZW4gbG9ja3MgdGhlIG9ibGlnYXRpb24gYW5kIG1hcmtzIHRoZSBpbnZvaWNlIEZ1bmRlZC4AAAAAC21hcmtfZnVuZGVkAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAACAAAH0AAAAAVFcnJvcgAAAA==",
        "AAAAAAAAAD5WaWV3OiB0b3RhbCB1bnJlbGVhc2VkIG9ibGlnYXRpb25zIGFjcm9zcyBhbGwgZnVuZGVkIGludm9pY2VzLgAAAAAAC29ibGlnYXRpb25zAAAAAAAAAAABAAAACw==",
        "AAAAAAAAAEtWaWV3OiBsaXN0IGludm9pY2UgSURzIHdoZXJlIGB1c2VyYCBpcyBlaXRoZXIgdGhlIGZyZWVsYW5jZXIgb3IgdGhlIGNsaWVudC4AAAAADWxpc3RfaW52b2ljZXMAAAAAAAABAAAAAAAAAAR1c2VyAAAAEwAAAAEAAAPqAAAABg==",
        "AAAAAAAAAMFDcmVhdGVzIGEgbmV3IG1pbGVzdG9uZSBlc2Nyb3cgaW52b2ljZS4KUmV0dXJucyB0aGUgc2VxdWVudGlhbCBpbnZvaWNlIElEIChzdGFydGluZyBhdCAxKSwgd2hpY2ggYWxzbyBzZXJ2ZXMgYXMKdGhlIDY0LWJpdCBtdXhlZCBJRCBmb3IgZGVyaXZpbmcgdGhpcyBpbnZvaWNlJ3MgUHJvdG9jb2wgMzAgVy4uLiBkZXBvc2l0IGFkZHJlc3MuAAAAAAAADmNyZWF0ZV9pbnZvaWNlAAAAAAAGAAAAAAAAAApmcmVlbGFuY2VyAAAAAAATAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAABXRva2VuAAAAAAAAEwAAAAAAAAAKbWlsZXN0b25lcwAAAAAD6gAAAAsAAAAAAAAAEWRlbGl2ZXJ5X2RlYWRsaW5lAAAAAAAABgAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAABAAAD6QAAAAYAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAAD5WaWV3OiB1bnJlbGVhc2VkIG9ibGlnYXRpb25zIGZvciBhIHNwZWNpZmljIHRva2VuIFNBQyBhZGRyZXNzLgAAAAAAD29ibGlnYXRpb25zX2ZvcgAAAAABAAAAAAAAAAV0b2tlbgAAAAAAABMAAAABAAAACw==",
        "AAAAAAAAAERGcmVlbGFuY2VyIG1hcmtzIHRoZSBuZXh0IHNlcXVlbnRpYWwgUGVuZGluZyBtaWxlc3RvbmUgYXMgU3VibWl0dGVkLgAAABBzdWJtaXRfbWlsZXN0b25lAAAAAgAAAAAAAAACaWQAAAAAAAYAAAAAAAAABWluZGV4AAAAAAAABAAAAAEAAAPpAAAAAgAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAE5DbGllbnQgYXBwcm92ZXMgYSBTdWJtaXR0ZWQgbWlsZXN0b25lLCByZWxlYXNpbmcgaXRzIHBheW91dCB0byB0aGUgZnJlZWxhbmNlci4AAAAAABFhcHByb3ZlX21pbGVzdG9uZQAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVpbmRleAAAAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAAAAACdWaWV3OiB0b3RhbCBudW1iZXIgb2YgaW52b2ljZXMgY3JlYXRlZC4AAAAAEWdldF9pbnZvaWNlX2NvdW50AAAAAAAAAAAAAAEAAAAG",
        "AAAAAAAAAIFDbGllbnQgcmVmdW5kcyBhbGwgdW5yZWxlYXNlZCBmdW5kcyBpZiB0aGUgZGVsaXZlcnkgZGVhZGxpbmUgaGFzIHBhc3NlZAphbmQgdGhlIG5leHQgdW5yZWxlYXNlZCBtaWxlc3RvbmUgaGFzIE5PVCBiZWVuIHN1Ym1pdHRlZC4AAAAAAAARcmVmdW5kX3VucmVsZWFzZWQAAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPpAAAACwAAB9AAAAAFRXJyb3IAAAA=",
        "AAAAAAAAAFBGcmVlbGFuY2VyIGF1dG8tY2xhaW1zIGEgU3VibWl0dGVkIG1pbGVzdG9uZSBvbmNlIHRoZSByZXZpZXcgd2luZG93IGhhcyBlbGFwc2VkLgAAABJjbGFpbV9hZnRlcl9yZXZpZXcAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVpbmRleAAAAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAABUVycm9yAAAA",
        "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAABQAAAAAAAAAAAAAAB0NyZWF0ZWQAAAAAAAAAAAAAAAAGRnVuZGVkAAAAAAAAAAAAAAAAAAlDb21wbGV0ZWQAAAAAAAAAAAAAAAAAAAhSZWZ1bmRlZAAAAAAAAAAAAAAACUNhbmNlbGxlZAAAAA==",
        "AAAAAQAAAAAAAAAAAAAAB0ludm9pY2UAAAAACwAAAAAAAAAGY2xpZW50AAAAAAATAAAAAAAAAApjcmVhdGVkX2F0AAAAAAAGAAAAAAAAABFkZWxpdmVyeV9kZWFkbGluZQAAAAAAAAYAAAAAAAAACmZyZWVsYW5jZXIAAAAAABMAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAptaWxlc3RvbmVzAAAAAAPqAAAH0AAAAAlNaWxlc3RvbmUAAAAAAAAAAAAACHJlbGVhc2VkAAAACwAAAAAAAAANcmV2aWV3X3dpbmRvdwAAAAAAAAYAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAAAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAV0b3RhbAAAAAAAAAs=",
        "AAAAAQAAAAAAAAAAAAAACU1pbGVzdG9uZQAAAAAAAAMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAGc3RhdHVzAAAAAAfQAAAAD01pbGVzdG9uZVN0YXR1cwAAAAAAAAAADHN1Ym1pdHRlZF9hdAAAAAY=",
        "AAAAAgAAAAAAAAAAAAAAD01pbGVzdG9uZVN0YXR1cwAAAAADAAAAAAAAAAAAAAAHUGVuZGluZwAAAAAAAAAAAAAAAAlTdWJtaXR0ZWQAAAAAAAAAAAAAAAAAAAhSZWxlYXNlZA==",
        "AAAABAAAAAAAAAAAAAAABUVycm9yAAAAAAAADgAAAAAAAAARSW52YWxpZE1pbGVzdG9uZXMAAAAAAAABAAAAAAAAAA9JbnZhbGlkRGVhZGxpbmUAAAAAAgAAAAAAAAATSW52YWxpZFJldmlld1dpbmRvdwAAAAADAAAAAAAAAAlTYW1lUGFydHkAAAAAAAAEAAAAAAAAAA9JbnZvaWNlTm90Rm91bmQAAAAABQAAAAAAAAANSW52YWxpZFN0YXR1cwAAAAAAAAYAAAAAAAAAFUludmFsaWRNaWxlc3RvbmVJbmRleAAAAAAAAAcAAAAAAAAAEE1pbGVzdG9uZU5vdE5leHQAAAAIAAAAAAAAABZJbnZhbGlkTWlsZXN0b25lU3RhdHVzAAAAAAAJAAAAAAAAABZSZXZpZXdXaW5kb3dOb3RFbGFwc2VkAAAAAAAKAAAAAAAAABFEZWFkbGluZU5vdFBhc3NlZAAAAAAAAAsAAAAAAAAAG1N1Ym1pdHRlZE1pbGVzdG9uZVByb3RlY3RlZAAAAAAMAAAAAAAAABtJbnN1ZmZpY2llbnRDb250cmFjdEJhbGFuY2UAAAAADQAAAAAAAAAPTm90aGluZ1RvUmVmdW5kAAAAAA4=",
        "AAAABQAAAAAAAAAAAAAAC0Z1bmRlZEV2ZW50AAAAAAEAAAAGZnVuZGVkAAAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAABW11eGVkAAAAAAAAAQAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADENyZWF0ZWRFdmVudAAAAAEAAAAHY3JlYXRlZAAAAAAEAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAACmZyZWVsYW5jZXIAAAAAABMAAAAAAAAAAAAAAAZjbGllbnQAAAAAABMAAAAAAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADVJlZnVuZGVkRXZlbnQAAAAAAAABAAAACHJlZnVuZGVkAAAAAgAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADVJlbGVhc2VkRXZlbnQAAAAAAAABAAAACHJlbGVhc2VkAAAABAAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAVpbmRleAAAAAAAAAQAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAAAAAARhdXRvAAAAAQAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADkNhbmNlbGxlZEV2ZW50AAAAAAABAAAACWNhbmNlbGxlZAAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAI=",
        "AAAABQAAAAAAAAAAAAAADlN1Ym1pdHRlZEV2ZW50AAAAAAABAAAACXN1Ym1pdHRlZAAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAFaW5kZXgAAAAAAAAEAAAAAAAAAAI=" ]),
      options
    )
  }
  public readonly fromJSON = {
    fund: this.txFromJSON<Result<void>>,
        cancel: this.txFromJSON<Result<void>>,
        get_invoice: this.txFromJSON<Result<Invoice>>,
        mark_funded: this.txFromJSON<Result<void>>,
        obligations: this.txFromJSON<i128>,
        list_invoices: this.txFromJSON<Array<u64>>,
        create_invoice: this.txFromJSON<Result<u64>>,
        obligations_for: this.txFromJSON<i128>,
        submit_milestone: this.txFromJSON<Result<void>>,
        approve_milestone: this.txFromJSON<Result<void>>,
        get_invoice_count: this.txFromJSON<u64>,
        refund_unreleased: this.txFromJSON<Result<i128>>,
        claim_after_review: this.txFromJSON<Result<void>>
  }
}