# DoraHacks BUIDL Submission Package — Susu Escrow

**Hackathon:** Stellar Hacks: Full Orbit ($10,000 XLM prize pool)  
**Submission Deadline:** Tue Dec 29, 2026, 20:00 UTC  
**Platform Tag:** Stellar Soroban  
**Network:** Stellar Testnet (Protocol 30 "Bell")

> All deployment values below are filled from our own verified Stellar Testnet deployment and the live Vercel app. Submit via the user's DoraHacks account with explicit approval.

---

## 1. Core BUIDL Form Fields

### Project Name
**Susu Escrow**

### Tagline *(76 chars — limit 80)*
Milestone escrow on Soroban with one Protocol 30 deposit address per invoice

### Links
- **GitHub Repository:** `https://github.com/ri2ch/susu-escrow`
- **Live Demo (Vercel):** `https://susu-escrow.vercel.app`
- **Testnet Contract (Stellar Expert):** `https://stellar.expert/explorer/testnet/contract/CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`

### Short Summary *(1-Paragraph Elevator Pitch)*
**Susu Escrow: milestone escrow with one deposit address per invoice.** Freelancers in Ghana and across Africa invoice overseas clients but risk non-payment after delivery, while clients risk paying before delivery. Susu Escrow holds milestone payments in a Soroban smart contract on Stellar Testnet (Protocol 30 "Bell"). The client funds once—either directly via `fund(id)` or by sending to that invoice's own Protocol 30 muxed contract deposit address (`W...`), matching deposits automatically without memos. The client approves each milestone to release funds; if the client goes silent past the review window, the freelancer can auto-claim; if the freelancer misses the delivery deadline, the client can refund unreleased funds. Contract ID: `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`. Live demo: `https://susu-escrow.vercel.app`. Not built in v1: Mobile Money off-ramp.

---

## 2. Full BUIDL Description (Mapped to the 100-Point Full Orbit Rubric)

### What Susu Escrow Does
Susu Escrow is a milestone-based escrow application on **Stellar Soroban (Testnet, Protocol 30 "Bell")** built for cross-border freelance invoicing. A freelancer defines 1–10 payment milestones, a delivery deadline, and a client review window. The client funds the escrow once in Testnet XLM (native SAC). Funds are released milestone by milestone upon client approval, with symmetric on-chain timeout rules protecting both parties.

---

### Working Product (30 / 100 pts)
> *"Does it build, run and do what your README says?"*

- **End-to-end live on Stellar Testnet:** Deployed `susu_escrow` contract (`CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`) + live Vite + React app (`https://susu-escrow.vercel.app`) + single-command local run (`cd web && npm install && npm run dev`).
- **Zero-friction 60-second judge test (Demo Keys Mode):** Judges do not need to install or fund a browser wallet extension to test the full lifecycle:
  1. Open `https://susu-escrow.vercel.app` and click **"Enable Demo Keys (Testnet)"** (generates ephemeral browser-local Freelancer and Client Testnet keypairs and funds both via Friendbot).
  2. As **Freelancer**, create a 2-milestone invoice (e.g., 10 XLM + 15 XLM, review window 120s) and open the generated share link `/i/<id>`.
  3. Switch to **Client** and fund the invoice via **"Fund from Wallet"** (`fund(id)`) or by sending Testnet XLM to the invoice's Protocol 30 `W...` deposit address + **"Confirm Deposit"** (`mark_funded(id)`).
  4. Switch to **Freelancer** and click **"Submit Milestone 1"** (`submit_milestone`).
  5. Switch to **Client** and click **"Approve & Release"** (`approve_milestone`), or wait out the 120s review window as **Freelancer** to test **"Claim After Review"** (`claim_after_review`).
  6. Click any returned transaction hash (or open the in-app **Verify** panel) to inspect the live execution on **Stellar Expert (Testnet)**.
- **Verified On-Chain Evidence (Our Own Deployment):**
  - Contract ID: `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW`
  - Deploy TX: `ed320611fdb8e9766791f0ca196e1472606b68f5fdb4f6bdc669a1b59af46af8`
  - `create_invoice` TX: `a4ada79bfc08931fb60d18e1f015732bc472c7ad8e2e9c89365781b157611028`
  - `fund` TX: `bf6d48bf2c225e3a02d305d15e87435d9c6091a4722168ed78de38d2eab23ea9`
  - SAC Transfer to `W...` Muxed Address TX: `8a4d9d84311a0f19cfd0316d4ecddfd8da418f25576cd7b3643993d3e7b06dfe`
  - `mark_funded` TX: `309bd61a63a5216889bbe1cd535f8e6be887c69ca63927f0873499e7a7205433`
  - `submit_milestone` TX: `fc34714f7e3cf9fc87a5735964005b8068f4d5a6c567a64ad4371fc801b442e2`
  - `approve_milestone` TX: `d3c7b5220813c23db936a8295c1c7b137557ac073c4a602cc1b2fc64a2a16cbf`
  - `claim_after_review` / `refund_unreleased` TX: `63762cfc5eeae0dfdbb7e3ad5229aa5b701432d082573dbe35278c4d91ff353d` / `e84c7fbb0ab2ad67ca9ddeb4051b024401dc4617a670c99dd1652ebeb732cc29`

---

### Innovation (25 / 100 pts)
> *"Is this new for Stellar, or a real twist on a known idea?"*

- **Protocol 30 ("Bell") CAP-84 `W...` Muxed Contract Deposit Addresses:** Rather than deploying a contract per invoice or forcing clients to type error-prone payment memos, Susu Escrow assigns every invoice its own `W...` muxed deposit address on a single `susu_escrow` contract (encoding `invoice.id` as the 64-bit muxed ID). When a client transfers XLM via the Stellar Asset Contract (SAC) to that `W...` address, the transfer event carries `to_muxed_id`, allowing deterministic event-based reconciliation and balance-verified `mark_funded(id)` accounting against `obligations()`.
- **Two-Sided Timeout State Machine:** Combines client-side missed-deadline refunds (`refund_unreleased(id)`, strictly protecting already-submitted milestones) with freelancer-side anti-ghosting auto-claims (`claim_after_review(id, index)`).
- **Deliberately Original Scope:** Avoids saturated hackathon patterns (such as x402 paywalls) in favor of a freshly shipped Protocol 30 primitive applied to a concrete payments problem.

---

### Market Fit (25 / 100 pts)
> *"Who is it for, and would they actually use it?"*

- **Clear Target Users:** Freelancers, developers, designers, and boutique agencies in **Ghana and across Africa** invoicing overseas clients, plus international clients who want deliverable-gated payment protection before wiring funds abroad.
- **Why Stellar Fits:** Cross-border freelance payouts suffer from high wire fees, multi-day settlement delays, and zero escrow protection. Stellar's sub-cent transaction fees, ~5-second finality, native SAC tokens, and memo-less `W...` invoice deposit addresses make milestone escrow practical even for $100–$1,000 milestones.
- **Honest Scope Boundary:** Mobile Money (MoMo) cash-in/cash-out off-ramps and Mainnet deployment are explicitly out of scope for v1; all payouts settle in Testnet XLM so every feature in the app is genuinely live on-chain.

---

### Code Quality (20 / 100 pts)
> *"Would another developer trust it and build on it?"*

- **Clean Soroban Rust State Machine:** Strict `Status` and `MilestoneStatus` transitions, `require_auth()` on every mutating entrypoint, checks-effects-interactions (storage updated before SAC transfers), `extend_ttl()` on every write, and zero admin backdoors.
- **Comprehensive Unit Test Suite (`cargo test`):** Covers happy-path lifecycle, unauthorized caller rejection, approve-before-submit rejection, review-window auto-claim timing, missed-deadline refund math (`total - released`), milestone bounds (1–10, positive amounts), double-release prevention, and underfunded `mark_funded` rejection.
- **Typed Frontend & Clean Repo Hygiene:** TypeScript + Vite + React on `@stellar/stellar-sdk@17.4.0` (Node 22.12+), Varial wallet connect, MIT License, zero committed secrets, documented `.env.example`, `AGENTS.md`, and single-command local start.

---

## 3. Pre-Submission QA Checklist (Mirrors Spec §8)

- [ ] Public GitHub repository created during the sprint with clean commit history (`https://github.com/ri2ch/susu-escrow`).
- [ ] `README.md` states what it does, who it is for, how to run it, and honestly discloses out-of-scope / unbuilt parts (MoMo off-ramp, Mainnet).
- [ ] "How to run" includes setup steps, env vars (`.env.example`, zero secrets), and one command to start the demo (duplicated in `AGENTS.md`).
- [ ] `contracts/` builds cleanly (`stellar contract build`) and passes `cargo test`.
- [x] Deployed on Stellar Testnet; `CB2O7LGBEOC4YJQTZPQPAVPOCN4SGMN6P3RIBCPJGTKZZPN2ZTMAGUAW` and all lifecycle tx hashes replaced and verified on `https://stellar.expert/explorer/testnet`.
- [ ] Live Vercel URL (`https://susu-escrow.vercel.app`) loads cleanly and passes the 60-second Demo Keys Mode end-to-end test.
- [ ] Clean-clone verification completed from a fresh directory following only `README.md`.
- [ ] MIT `LICENSE` present at repo root; zero secrets or private keys anywhere in repo or git history.
- [ ] *(Optional)* Short 2–3 min demo video / screenshots attached.
- [ ] DoraHacks BUIDL submitted before **Tue Dec 29, 2026, 20:00 UTC** from the user's single account with explicit approval.
