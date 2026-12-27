# AGENTS.md — Susu Escrow Repository Guide

Operational instructions for coding agents and contributors working on **Susu Escrow** (Stellar Hacks: Full Orbit).

---

## 1. Repository Layout & Ownership

- `contracts/` — Soroban Rust smart contract (`susu_escrow`, `soroban-sdk = "30.0.0"`, `wasm32v1-none`) and `soroban testutils` unit tests.
- `web/` — Vite + React 19 + TypeScript frontend (`@stellar/stellar-sdk@17.x`, Varial wallet connect, Demo Keys Mode).
- Root docs — `README.md`, `BUIDL-SUBMISSION.md`, `.env.example`, `.gitignore`, `LICENSE`, `AGENTS.md`.

Keep changes scoped to your workstream; do not overwrite sibling workstreams without coordinating.

---

## 2. How to Build & Run

### Smart Contract (`contracts/`)
```bash
cd contracts
cargo test
stellar contract build
```
Target artifact: `target/wasm32v1-none/release/susu_escrow.wasm`.
Toolchain baseline: **Stellar CLI 30.0.1**, **Soroban Rust SDK 30.0.0**, **Protocol 30 ("Bell")**.

### Frontend (`web/`)
```bash
cp .env.example web/.env.local
cd web && npm install && npm run dev
```
Production build check:
```bash
cd web && npm run build
```
Runtime baseline: **Node.js 22.12+**, `@stellar/stellar-sdk@17.4.0` (required for Protocol 30 `W...` muxed contract addresses).

---

## 3. Environment Variables

All required variables are documented in `.env.example`:
- `NEXT_PUBLIC_STELLAR_NETWORK=testnet`
- `NEXT_PUBLIC_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org`
- `NEXT_PUBLIC_HORIZON_URL=https://horizon-testnet.stellar.org`
- `NEXT_PUBLIC_ESCROW_CONTRACT_ID` — deployed Testnet contract ID
- `NEXT_PUBLIC_XLM_SAC_ID` — native XLM SAC ID on Testnet
- `NEXT_PUBLIC_DEMO_MODE=true` — enables browser-local Friendbot-funded demo accounts

---

## 4. Security, Secret Hygiene & Hackathon Integrity Rules

1. **Zero secrets in git:** Never commit `.env`, `.env.local`, Stellar secret keys (`S...`), seed phrases, or `.stellar/` keystores. Demo accounts must be generated ephemerally in browser `localStorage` and funded via Friendbot.
2. **Zero fabricated on-chain evidence:** Never invent, guess, or borrow contract IDs or transaction hashes. Every ID and hash in `README.md`, `BUIDL-SUBMISSION.md`, and the app's Verify panel must come from our own Stellar Testnet deployment and be verified on `https://stellar.expert/explorer/testnet`.
3. **Contract safety invariants:**
   - Call `require_auth()` on the exact authorized party for every state-changing method.
   - Follow checks-effects-interactions (mutate storage before SAC token transfers).
   - Call `extend_ttl()` on instance and invoice entries on every write.
4. **Honest scope:** Never claim a Mobile Money (MoMo) off-ramp, Mainnet deployment, or unbuilt features. Document any unfinished or fallback behavior plainly in `README.md`.
