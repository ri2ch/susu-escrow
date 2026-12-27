# Susu Escrow

**Milestone escrow on Stellar Soroban with one Protocol 30 (`W...`) deposit address per invoice.**

Built by **Khalil / RI2CH** for **Stellar Hacks: Full Orbit** on **Stellar Testnet (Protocol 30 "Bell")**.

> **Live demo:** https://susu-escrow.vercel.app  
> **Demo video (84 s):** [demo.mp4](./demo.mp4)  
> **Testnet contract:** `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW` — [view on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW)

![Dashboard with Protocol 30 muxed deposit address](./docs/screenshots/01-dashboard-and-muxed-address.png)

---

## Judge 60-Second Quickstart

No wallet extension needed.

1. Open https://susu-escrow.vercel.app and click **Enable Demo Keys (Testnet)**. Two throwaway Testnet accounts (Freelancer and Client) are created in your browser and funded by Friendbot.
2. On **01 Create Escrow / Invoice**, keep the demo addresses, set two milestones (e.g. 10 + 15 XLM) and a short review window (2 minutes), then click **Create Escrow & Generate W Address**. The right panel shows the invoice's own `W...` deposit address and QR code.
3. Open **02 Client Funding & Matcher** and switch the header role to **Client**. Either click **Fund Escrow** (direct `fund(id)`) or click **Send SAC Transfer to W Address**, watch the matcher report `to_muxed_id`, then click **Reconcile: mark_funded(id)**.
4. Open **03 Milestone Review & Release**, switch to **Freelancer**, click **Submit Deliverable** on M1, switch to **Client**, and click **Approve & Release**.
5. Open **04 Auto-Claim & Refund Guard** to see both timeout protections, then **05 Testnet Tx Explorer** to open every transaction on Stellar Expert.

---

## 1. Problem & Market Fit

Freelancers and small studios in Ghana and across Africa deliver software, design, and consulting work to overseas clients and face a two-sided trust gap:

- **Freelancer risk:** deliver first and risk non-payment, ghosting, or slow, expensive cross-border wires.
- **Client risk:** prepay an overseas contractor with no delivery protection.
- **Reconciliation friction:** crypto invoices that rely on memos break when clients omit or mistype them.

Susu Escrow closes both sides on Stellar Soroban:

1. The freelancer creates a milestone invoice with a delivery deadline and a client review window.
2. The client funds once, directly via `fund(id)` or by sending to the invoice's own Protocol 30 muxed deposit address (`W...`), so the deposit is matched with no memo.
3. The client approves each delivered milestone to release funds.
4. **Two-sided timeout protection:** if the client goes silent past the review window, the freelancer can call `claim_after_review`; if the freelancer misses the delivery deadline without submitting, the client can call `refund_unreleased`. A submitted milestone is protected from refund.

*("Susu" refers to the Ghanaian community-trust tradition. Susu Escrow is a bilateral milestone escrow, not a rotating-savings pool.)*

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser — Vite + React + TypeScript (Vercel)"]
    UI["5 screens: Create · Funding & Matcher · Milestones · Timeout Guards · Tx Explorer"]
    DK["Demo Keys mode (Friendbot) / Varial wallet"]
    SDK["@stellar/stellar-sdk 17.x\nStrKey muxed-contract W... derivation"]
    POLL["Event poller: Soroban RPC getEvents\nmatch SAC to_muxed_id"]
  end
  subgraph Testnet["Stellar Testnet — Protocol 30"]
    RPC["Soroban RPC"]
    HZ["Horizon"]
    ESC["susu_escrow contract\nCB2O7LGB...MAGUAW"]
    SAC["Native XLM SAC\nCDLZFC3S...GCYSC"]
  end
  UI --> DK --> SDK
  SDK -->|create / fund / submit / approve / claim / refund| RPC --> ESC
  UI -->|client SAC transfer to invoice W... address| SAC
  SAC -->|transfer event with to_muxed_id = invoice id| POLL --> UI
  ESC -->|fund, release, refund via SAC| SAC
  UI --> HZ
```

### Tech stack
- **Contract:** Rust, `soroban-sdk = "30.0.0"`, Stellar CLI 30.0.1, `wasm32v1-none`.
- **Frontend:** Vite, React 19, TypeScript, `@stellar/stellar-sdk` 17.x (lockfile resolves 17.5.0), `qrcode.react`, Varial / Freighter-compatible wallet plus Demo Keys mode.
- **Asset:** native XLM Stellar Asset Contract on Testnet.

---

## 3. Protocol 30 `W...` Muxed Contract Deposit Addresses

Protocol 30 (CAP-84) muxed contract addresses combine a contract ID with a 64-bit ID into one `W...` destination.

- **One address per invoice:** invoice `id` is the muxed ID on the single `susu_escrow` contract. The frontend derives the `W...` address with `StrKey.encodeMuxedContract` (the SDK cannot construct it inside the contract; see `contracts/RISK_GATE.md`).
- **Memo-less matching:** the SAC `transfer` accepts a `W...` destination, and the transfer event records the ID in `to_muxed_id`. The matcher polls `getEvents` for `to_muxed_id == invoice.id`.
- **Balance check:** `mark_funded(id)` confirms the contract balance covers `obligations()` plus this invoice before marking it `Funded`.
- **Direct path:** `fund(id)` pulls the total with client authorization in one click.

---

## 4. Screenshots

| Create + W... deposit address | Milestone review and release | Stellar Testnet contract proof |
|---|---|---|
| ![](./docs/screenshots/01-dashboard-and-muxed-address.png) | ![](./docs/screenshots/02-milestone-escrow-workflow.png) | ![](./docs/screenshots/03-testnet-contract-proof.png) |

Demo video: [demo.mp4](./demo.mp4) (84 seconds, captioned).

---

## 5. Contract Interface

| Function | Caller | Summary |
|---|---|---|
| `create_invoice(...)` | Freelancer | 1–10 positive milestones, future deadline, distinct parties; returns `id`. |
| `fund(id)` | Client | Direct funding; locks the total. |
| `mark_funded(id)` | Client | Reconciles a SAC transfer sent to the invoice `W...` address. |
| `submit_milestone(id, index)` | Freelancer | Marks the next milestone submitted. |
| `approve_milestone(id, index)` | Client | Releases the milestone to the freelancer. |
| `claim_after_review(id, index)` | Freelancer | Releases a submitted milestone after the review window. |
| `refund_unreleased(id)` | Client | Refunds unreleased funds after the deadline if the next milestone is unsubmitted. |
| `cancel(id)` | Freelancer | Cancels an unfunded invoice. |
| `get_invoice` / `obligations` / `list_invoices` | View | Read state. |

Security: `require_auth` on every state change, checks-effects-interactions, `extend_ttl` on writes, no admin key.

---

## 6. How to Run

Prerequisites: Node.js 22.12+ and npm. Optional for contracts: Rust with `wasm32v1-none`, Stellar CLI 30.0.1.

```bash
cp .env.example web/.env.local
cd web && npm install && npm run dev
```

Contract tests:

```bash
cd contracts && cargo test
```

Environment variables are documented in `.env.example` (no secrets).

---

## 7. Live Deployment & On-Chain Evidence (Stellar Testnet)

All values are from this project's own deployment. Each hash was re-checked on Horizon Testnet on Dec 27, 2026 and is successful.

| Action | Transaction |
|---|---|
| Upload WASM | [9577aa0d…abfdf036](https://stellar.expert/explorer/testnet/tx/9577aa0dbba3d3ecf870eb708f348f1f30e3dea6b124938ef7319482abfdf036) |
| Deploy contract | [ed320611…9af46af8](https://stellar.expert/explorer/testnet/tx/ed320611fdb8e9766791f0ca196e1472606b68f5fdb4f6bdc669a1b59af46af8) |
| create_invoice #1 | [a4ada79b…57611028](https://stellar.expert/explorer/testnet/tx/a4ada79bfc08931fb60d18e1f015732bc472c7ad8e2e9c89365781b157611028) |
| fund #1 (direct) | [bf6d48bf…eab23ea9](https://stellar.expert/explorer/testnet/tx/bf6d48bf2c225e3a02d305d15e87435d9c6091a4722168ed78de38d2eab23ea9) |
| submit_milestone #1 M1 | [fc34714f…01b442e2](https://stellar.expert/explorer/testnet/tx/fc34714f7e3cf9fc87a5735964005b8068f4d5a6c567a64ad4371fc801b442e2) |
| approve_milestone #1 M1 | [d3c7b522…a2a16cbf](https://stellar.expert/explorer/testnet/tx/d3c7b5220813c23db936a8295c1c7b137557ac073c4a602cc1b2fc64a2a16cbf) |
| submit_milestone #1 M2 | [d9f454c0…ea2181b4](https://stellar.expert/explorer/testnet/tx/d9f454c08c068b3fa97c0b9c2fe8f9f34968c2ed140a12bb81f9ad58ea2181b4) |
| approve_milestone #1 M2 (Completed) | [326e2d56…46731ad3](https://stellar.expert/explorer/testnet/tx/326e2d561a4df156c58a68422f85806a1c7a328743d7dc87e2ef0bf546731ad3) |
| create_invoice #2 | [a3d18088…4e33e62d](https://stellar.expert/explorer/testnet/tx/a3d1808880ee1b5abea7e0c976efe22e4c400d422cadc8e786b643e64e33e62d) |
| SAC transfer to W... address #2 | [8a4d9d84…e7b06dfe](https://stellar.expert/explorer/testnet/tx/8a4d9d84311a0f19cfd0316d4ecddfd8da418f25576cd7b3643993d3e7b06dfe) |
| mark_funded #2 (muxed) | [309bd61a…a7205433](https://stellar.expert/explorer/testnet/tx/309bd61a63a5216889bbe1cd535f8e6be887c69ca63927f0873499e7a7205433) |
| submit_milestone #2 | [2c87dc5b…beed3e70](https://stellar.expert/explorer/testnet/tx/2c87dc5b5b62de97781f167ffd0e929d08a8afe501592678c3cc2ffdbeed3e70) |
| claim_after_review #2 (Completed, auto) | [63762cfc…91ff353d](https://stellar.expert/explorer/testnet/tx/63762cfc5eeae0dfdbb7e3ad5229aa5b701432d082573dbe35278c4d91ff353d) |
| create_invoice #3 | [06df6de2…9fde8f74](https://stellar.expert/explorer/testnet/tx/06df6de20da671d08c1611587c94ad2a76950be0e05441477eb209d29fde8f74) |
| fund #3 | [e1fcc6dc…8e7793cc](https://stellar.expert/explorer/testnet/tx/e1fcc6dceb64db00bfd4a347d3a56038a5548d47bde0dec411f9f1db8e7793cc) |
| refund_unreleased #3 (Refunded) | [e84c7fbb…b732cc29](https://stellar.expert/explorer/testnet/tx/e84c7fbb0ab2ad67ca9ddeb4051b024401dc4617a670c99dd1652ebeb732cc29) |

Contract: [CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW](https://stellar.expert/explorer/testnet/contract/CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW)

---

## 8. Honest Scope (v1)

- Mobile Money cash-in/cash-out is **not built**. Settlement is Testnet XLM.
- Testnet only; no Mainnet deployment.
- No x402 or passkeys.
- Known UI limitations: the settlement-asset dropdown lists a TUSD option that still settles in native XLM; milestone action buttons are not hidden by the selected demo role (the contract still enforces the correct signer).

## License

[MIT](./LICENSE). Copyright (c) 2026 RI2CH.
