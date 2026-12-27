# Susu Escrow

**Milestone escrow on Stellar Soroban with one Protocol 30 (`W...`) deposit address per invoice.**

Built for **Stellar Hacks: Full Orbit** on **Stellar Testnet (Protocol 30 "Bell")**.

> **Live Demo:** `https://susu-escrow.vercel.app`  
> **Testnet Contract ID:** `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`  
> **Explorer:** `https://stellar.expert/explorer/testnet/contract/CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`

---

## 1. Problem & Market Fit

Freelancers and small studios in Ghana and across Africa routinely deliver software, design, and consulting work to overseas clients—and face a painful two-sided trust gap:

- **Freelancer risk:** Deliver the work first and risk non-payment, ghosting, or slow cross-border wire settlement with high intermediary fees.
- **Client risk:** Prepay a new overseas contractor up front with no enforceable delivery protection.
- **Reconciliation friction:** Even when teams try crypto invoices, matching incoming transfers to specific invoices relies on fragile, human-typed memos that clients frequently omit or mistype.

**Susu Escrow** closes both sides of the trust gap on Stellar Soroban with sub-cent fees and ~5-second finality:

1. The freelancer creates a milestone invoice with a **delivery deadline** and a **client review window**.
2. The client funds the escrow once—either directly via `fund(id)` or by transferring to that invoice's dedicated **Protocol 30 muxed contract deposit address (`W...`)** so deposits match automatically with zero memos.
3. As each milestone is delivered, the client approves release on-chain.
4. **Two-sided timeout protection:**
   - **Anti-ghosting:** If the freelancer submits a milestone and the client goes silent past `review_window`, the freelancer can invoke `claim_after_review(id, index)` to release the milestone automatically.
   - **Missed-deadline refund:** If the freelancer misses `delivery_deadline` without submitting the next pending milestone, the client can invoke `refund_unreleased(id)` to reclaim all unreleased funds.

*(Naming note: "Susu" honors the Ghanaian community-trust tradition, while Susu Escrow is strictly a bilateral milestone escrow smart contract—not a rotating-savings pool.)*

---

## 2. Architecture

```text
┌───────────────────────────────────────────────────────────────────────────┐
│  Browser — Vite + React + TypeScript (web/, deployed on Vercel Hobby)            │
│  ├─ Wallet Connect: Stellar Wallets Kit (Varial / Freighter & others)     │
│  ├─ Demo Keys Mode: Ephemeral local Testnet keypairs + Friendbot funding  │
│  ├─ @stellar/stellar-sdk v17.4.0: build, simulate, sign & submit txs      │
│  └─ Event Poller: Soroban RPC getEvents (matches SAC `to_muxed_id`)       │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ HTTPS (Soroban RPC + Horizon Testnet)
                                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  Stellar Testnet — Protocol 30 "Bell"                                     │
│  ├─ Soroban RPC:  https://soroban-testnet.stellar.org                     │
│  └─ Horizon:      https://horizon-testnet.stellar.org                     │
│                               │                                           │
│                               ▼                                           │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │  Soroban Contract: `susu_escrow` (contracts/susu_escrow)            │  │
│  │  ├─ Storage: NextId, Invoice(id), total unreleased `obligations()`  │  │
│  │  ├─ Direct funding path:  `fund(id)` (SAC transfer via client auth) │  │
│  │  ├─ Muxed funding path:   SAC transfer -> `W...` + `mark_funded(id)`│  │
│  │  ├─ Lifecycle: create -> fund -> submit -> approve / auto-claim     │  │
│  │  └─ Safety:    missed-deadline `refund_unreleased(id)`, `cancel(id)` │  │
│  └─────────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────────┘
```

### Tech Stack ($0 Budget)
- **Smart Contract:** Rust, `soroban-sdk = "30.0.0"`, Stellar CLI `30.0.1`, target `wasm32v1-none`.
- **Frontend:** Vite, React 19, TypeScript, plain CSS design tokens, `@stellar/stellar-sdk@17.x`, `qrcode.react`; wallet connect via Varial (or any injected Freighter-compatible Stellar wallet) plus Demo Keys Mode.
- **Asset:** Native XLM Stellar Asset Contract (SAC) on Stellar Testnet (funded via Friendbot so judges need zero trustline setup).

---

## 3. Protocol 30 ("Bell") `W...` Muxed Contract Addresses

Protocol 30 introduced **CAP-84 muxed contract addresses (`W...`)**, which combine a Soroban contract ID with a 64-bit integer ID into a single destination address.

How Susu Escrow uses them:
- **One deposit address per invoice:** Each invoice's `id: u64` doubles as its muxed ID on the single `susu_escrow` contract, producing a unique `W...` deposit address (rendered with a QR code on `/i/<id>`).
- **Memo-less reconciliation:** The Stellar Asset Contract (SAC) `transfer` function accepts a `W...` address as its `to` argument (a plain `Address` rejects `W...`, whereas `MuxedAddress` accepts both). When a client transfers XLM to the invoice's `W...` address, the emitted SAC transfer event automatically records the invoice ID in `to_muxed_id`.
- **On-chain accounting:** The frontend polls Soroban RPC `getEvents` for transfers matching `to_muxed_id == invoice.id`, and `mark_funded(id)` verifies that the contract's actual token balance covers `obligations() + invoice.total` before transitioning the invoice to `Funded`.
- **Direct fallback / primary path:** Clients can also fund in one click via `fund(id)`, which pulls `invoice.total` directly via client authorization without needing a separate transfer step.

---

## 4. Contract Interface Summary

| Function | Caller Auth | Summary |
|---|---|---|
| `create_invoice(freelancer, client, token, milestones, delivery_deadline, review_window) -> u64` | Freelancer | Validates 1–10 positive milestones, future deadline, and distinct parties; stores `Created` invoice and returns `id`. |
| `W...` deposit address (off-chain) | — | Not a contract function: the frontend derives each invoice's Protocol 30 `W...` muxed contract address from `(contract_id, invoice_id)` with `@stellar/stellar-sdk` `StrKey.encodeMuxedContract` (see `contracts/RISK_GATE.md`). |
| `fund(id)` | Client | Direct primary path: transfers `total` from client into escrow via SAC and marks `Funded`. |
| `mark_funded(id)` | Client | Reconciles a plain SAC transfer sent to the invoice's `W...` deposit address against contract `obligations()` and marks `Funded`. |
| `submit_milestone(id, index)` | Freelancer | Marks the next sequential `Pending` milestone as `Submitted` and records `submitted_at`. |
| `approve_milestone(id, index)` | Client | Transfers milestone `amount` to freelancer; marks invoice `Completed` once all milestones are released. |
| `claim_after_review(id, index)` | Freelancer | Releases a `Submitted` milestone if `now >= submitted_at + review_window` (anti-ghosting protection). |
| `refund_unreleased(id)` | Client | Refunds `total - released` if `now > delivery_deadline` and the next unreleased milestone is still `Pending`. |
| `cancel(id)` | Freelancer | Cancels an unfunded (`Created`) invoice. |
| `get_invoice(id) -> Invoice` / `obligations() -> i128` | View | Reads invoice state and total held unreleased escrow obligations. |

Security guarantees: `require_auth()` on every state-changing entrypoint, checks-effects-interactions (storage updated before SAC transfers), `extend_ttl()` on instance and invoice storage, no admin backdoor or hidden upgrade key.

---

## 5. Repository Layout

```text
susu-escrow/
├── contracts/               # Soroban Rust smart contract (`susu_escrow`) & unit tests
├── web/                     # Vite + React + TypeScript frontend, Varial wallet connect & Demo Keys Mode
├── .env.example             # Environment variable template (no secrets)
├── .gitignore               # Secret-safe ignore rules for Rust, Node, and Stellar keys
├── AGENTS.md                # Contributor & coding-agent runbook
├── BUIDL-SUBMISSION.md      # DoraHacks Full Orbit submission package & rubric mapping
├── LICENSE                  # MIT License
└── README.md                # Project documentation & verification guide
```

---

## 6. How to Run

### Prerequisites
- **Node.js 22.12+** and **npm** (required for `@stellar/stellar-sdk@17.4.0`)
- *(Optional, for contract development & unit tests)* **Rust** with `wasm32v1-none` target and **Stellar CLI 30.0.1**

### Quickstart (Web App — Single-Command Local Start)

1. Clone the repo and copy the example environment file (contains no secrets):
   ```bash
   cp .env.example web/.env.local
   ```
2. Install dependencies and start the app in one command:
   ```bash
   cd web && npm install && npm run dev
   ```
3. Open the local URL printed by Vite (default `http://localhost:5173`).

### 60-Second Judge Walkthrough (Zero Wallet Extension Required)
No browser wallet extension? Click **"Enable Demo Keys (Testnet)"** in the header:
1. The app generates two ephemeral Testnet keypairs (**Freelancer** and **Client**) in browser `localStorage` and funds both automatically via **Friendbot**.
2. Create a 2-milestone invoice as **Freelancer** (set a short review window, e.g. 120s, to test auto-claim if desired).
3. Switch to **Client** on `/i/<id>`, fund the invoice (via **Fund from Wallet** or the `W...` deposit address), then switch back to **Freelancer** to submit Milestone 1.
4. Switch to **Client** to click **Approve & Release** and inspect the live transaction hash on **Stellar Expert (Testnet)**.

### Running Contract Unit Tests
```bash
cd contracts && cargo test
```

---

## 7. Live Deployment & On-Chain Evidence (Stellar Testnet)

Every contract ID and transaction hash below is from our own Stellar Testnet deployment:

| Artifact / Lifecycle Action | ID / Transaction Hash | Stellar Expert (Testnet) |
|---|---|---|
| Live Web App | `https://susu-escrow.vercel.app` | — |
| `susu_escrow` Contract ID | `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW` | `https://stellar.expert/explorer/testnet/contract/CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW` |
| Native XLM SAC ID | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | `https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Contract Deploy | `ed320611fdb8e9766791f0ca196e1472606b68f5fdb4f6bdc669a1b59af46af8` | `https://stellar.expert/explorer/testnet/tx/ed320611fdb8e9766791f0ca196e1472606b68f5fdb4f6bdc669a1b59af46af8` |
| `create_invoice` | `a4ada79bfc08931fb60d18e1f015732bc472c7ad8e2e9c89365781b157611028` | `https://stellar.expert/explorer/testnet/tx/a4ada79bfc08931fb60d18e1f015732bc472c7ad8e2e9c89365781b157611028` |
| `fund` (Direct Path) | `bf6d48bf2c225e3a02d305d15e87435d9c6091a4722168ed78de38d2eab23ea9` | `https://stellar.expert/explorer/testnet/tx/bf6d48bf2c225e3a02d305d15e87435d9c6091a4722168ed78de38d2eab23ea9` |
| SAC Transfer to `W...` Muxed Address | `8a4d9d84311a0f19cfd0316d4ecddfd8da418f25576cd7b3643993d3e7b06dfe` | `https://stellar.expert/explorer/testnet/tx/8a4d9d84311a0f19cfd0316d4ecddfd8da418f25576cd7b3643993d3e7b06dfe` |
| `mark_funded` (Muxed Reconciliation) | `309bd61a63a5216889bbe1cd535f8e6be887c69ca63927f0873499e7a7205433` | `https://stellar.expert/explorer/testnet/tx/309bd61a63a5216889bbe1cd535f8e6be887c69ca63927f0873499e7a7205433` |
| `submit_milestone` | `fc34714f7e3cf9fc87a5735964005b8068f4d5a6c567a64ad4371fc801b442e2` | `https://stellar.expert/explorer/testnet/tx/fc34714f7e3cf9fc87a5735964005b8068f4d5a6c567a64ad4371fc801b442e2` |
| `approve_milestone` | `d3c7b5220813c23db936a8295c1c7b137557ac073c4a602cc1b2fc64a2a16cbf` | `https://stellar.expert/explorer/testnet/tx/d3c7b5220813c23db936a8295c1c7b137557ac073c4a602cc1b2fc64a2a16cbf` |
| `claim_after_review` / `refund_unreleased` | `63762cfc5eeae0dfdbb7e3ad5229aa5b701432d082573dbe35278c4d91ff353d` / `https://stellar.expert/explorer/testnet/tx/e84c7fbb0ab2ad67ca9ddeb4051b024401dc4617a670c99dd1652ebeb732cc29` | `https://stellar.expert/explorer/testnet/tx/63762cfc5eeae0dfdbb7e3ad5229aa5b701432d082573dbe35278c4d91ff353d` / `https://stellar.expert/explorer/testnet/tx/e84c7fbb0ab2ad67ca9ddeb4051b024401dc4617a670c99dd1652ebeb732cc29` |

---

## 8. Honest Scope Disclosure (What Is Not Built / Out of Scope in v1)

To keep v1 focused on a rock-solid, end-to-end working Soroban escrow rather than half-wired mocks, the following are **intentionally out of scope** in this hackathon build:

- **Mobile Money (MoMo) cash-in / cash-out off-ramp:** Not built and not simulated as a fake integration. All escrow funding and milestone payouts settle natively in **Testnet XLM** on Stellar.
- **Mainnet deployment:** v1 runs strictly on **Stellar Testnet** (Protocol 30).
- **x402 paywalls & passkeys:** Intentionally omitted in v1; wallet signing uses Varial (or a Freighter-compatible injected wallet) plus Demo Keys Mode for instant judge testing.

---

## License

Released under the [MIT License](./LICENSE). Copyright (c) 2026 RI2CH.
