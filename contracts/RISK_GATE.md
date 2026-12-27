# Hour-1 Risk Gate — Protocol 30 Muxed Deposit Addresses (`W...` Addresses)

Verified on **2026-12-27** directly against the installed `soroban-sdk 30.1.0` (resolved from `soroban-sdk = "30.0.0"`) source code and `stellar 30.0.1` CLI.

## Verdict
**OFF-CHAIN / FRONTEND DERIVATION + ON-CHAIN SAC MUXED TRANSFER (GO)**

1. **In-contract derivation is NOT supported in production WASM:**
   - In `soroban-sdk-30.1.0/src/muxed_address.rs`, `MuxedAddress` exposes:
     - `MuxedAddress::from_str` / `from_string` / `from_string_bytes` (decodes an existing `G...`, `M...`, `C...`, or `W...` strkey via host fn `strkey_to_muxed_address`)
     - `From<Address>` / `From<&Address>` (wraps an unmuxed `Address` with `id() == None`)
     - `address(&self) -> Address` and `id(&self) -> Option<u64>`
   - There is **no production WASM constructor** to combine an `Address` and a `u64` muxed ID into a `MuxedAddress`. `testutils::MuxedAddress::new(address, id)` is strictly gated under `#[cfg(any(test, feature = "testutils"))]`.
   - Per `/workspace/bounties/stellar-hacks-spec.md` §4 ("Muxed deposit address note"), `deposit_address(id)` is **dropped** from the Soroban contract.

2. **Frontend / off-chain derivation (for Workstream B):**
   - The frontend uses `@stellar/stellar-sdk@17.4.0` (`StrKey.encodeMuxedContract` / `MuxedContract`) to deterministically derive the `W...` deposit address from `(contract_id, invoice_id)`, where `invoice_id: u64` is the sequential ID returned by `create_invoice` (starting at `1`).

3. **On-chain SAC muxed deposits WORK natively in Protocol 30 (CAP-84):**
   - `soroban_sdk::token::TokenInterface::transfer(env, from: Address, to: MuxedAddress, amount: i128)` accepts a `W...` `MuxedAddress` as `to`.
   - Sending tokens to the `W...` address credits the contract's base `C...` address balance and emits a SEP-41 / CAP-67 / CAP-84 `transfer` event with:
     - topics: `["transfer", from: Address, to: Address]`
     - data: `{ amount: i128, to_muxed_id: Some(invoice_id) }`
   - After the deposit lands, the frontend matches the event by `to_muxed_id == invoice_id` via Soroban RPC `getEvents`, and the client calls `mark_funded(invoice_id)` to lock the invoice's obligation and transition the invoice to `Status::Funded`.
   - Direct funding via `fund(invoice_id)` remains the primary 1-click path alongside the muxed `W...` deposit flow.
