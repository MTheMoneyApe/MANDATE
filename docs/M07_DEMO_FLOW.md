# MANDATE — M07-A 3-Minute Demo Flow & Verification

This document is the authoritative **3-Minute Hackathon Demo Script**, **Environment Evidence Matrix**, and **M07-A Verification Record** for the MANDATE web application (`apps/web`) on branch `feat/m07a-demo-experience` (base SHA `4ad2f423499a161df1627ac6315f9f351e593835`).

All 7 demo routes include the collapsible **3-Minute Demo Guide** (`DemoTourBar`) with timed segments, Prev/Next/step-jump navigation, plain-English security notes, and honest `DEMO` / `YACI` / `PREPROD` / `UNAVAILABLE` evidence badges.

---

## 1. Timed 3-Minute Hackathon Demo Script (0:00–3:00)

| Step | Time | Route | Badge | Presenter Talking Points & On-Screen Actions |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `0:00–0:25` | `/` | `DEMO` | **Protocol Thesis & Non-Custodial Guarantees.** Open the landing page. Highlight the core thesis: owner custody is immutable on-chain, agents can only propose bounded rebalances within policy limits, and signing on Preprod/Mainnet is intentionally disabled. Click **Next** in the 3-Min Demo bar to enter `/app`. |
| **2** | `0:25–0:55` | `/app` | `PREPROD` | **Portfolio Overview & Honest Data Modes.** Show the vault overview and the top-bar `DataSourceSwitcher` + `DemoBanner` + `LiveStatusStrip`. Toggle from `DEMO` to `LIVE` to demonstrate that when Preprod is unconfigured, MANDATE fails closed as `UNAVAILABLE` with zero silent mock fallback (and shows a neutral checking state while probing). Switch back to `DEMO` and click **Next**. |
| **3** | `0:55–1:20` | `/app/vaults/new` | `YACI` | **Vault Creation & ABI v3 Policy Bounds.** Walk through the 6-step vault creation wizard. Show how the owner defines an immutable payout address, daily notional caps, slippage ceilings, and oracle freshness windows *before* any capital is delegated. Note that live transaction signing is restricted to local Yaci DevKit test wallets. Click **Next**. |
| **4** | `1:20–1:55` | `/app/vaults/vault-ada-iag-02` | `YACI` | **Free Capital vs. Committed Escrow & Emergency Controls.** Inspect `vault-ada-iag-02`. Highlight the **"What this means for your funds"** callout in `SecurityControls`: free vault capital stays under owner control, revoking an agent blocks new trades immediately, while in-flight escrow settles or cancels independently. Expand `TxReviewPanel` to show the unsigned CBOR / inputs / outputs / fees / script hash review and the plain-language explanation of `SIMULATED DEX (MINSWAP V2: NO-GO)`. Click **Next**. |
| **5** | `1:55–2:15` | `/app/vaults/vault-ada-usdm-01/policies` | `PREPROD` | **On-Chain Policy Editor & Agent Delegation.** Show the policy parameters and agent delegation controls. Explain that policy updates require an owner signature and increment `policy_version` on-chain, automatically invalidating any stale agent intents signed against older policy versions. Click **Next**. |
| **6** | `2:15–2:40` | `/app/strategy` | `UNAVAILABLE` | **Advisory-Only Quant Engine & Simulated DEX.** Show `QuantEngineStatus` and strategy proposals. Emphasize that the quant engine is strictly advisory (never holds keys or signs transactions) and fails closed as `UNAVAILABLE` when offline. Reiterate that swaps settle against a local simulated CPMM escrow in demo/Yaci mode while Minswap V2 mainnet/preprod integration is deferred. Click **Next**. |
| **7** | `2:40–3:00` | `/app/activity` | `DEMO` | **Verifiable Audit Trail & Policy Rejections.** Show the filterable `ActivityLedger` logging confirmed, pending, and policy-rejected actions with nonce progression, policy version, and invariant notes. Demonstrate filtering to 0 results to show the clean empty state with **Reset filters**. Conclude the 3-minute walkthrough. |

---

## 2. Exact Environment Evidence Matrix

MANDATE never fabricates live chain connectivity, wallet signing, or DEX execution. Every badge in the UI maps strictly to the following verified capabilities:

| Badge | Environment | Data Source | Wallet / Signing | DEX / Settlement | Failure Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`DEMO`** | Local offline fixture mode | Deterministic local fixtures in `apps/web` (`MOCK_M01_V1`) | Read-only UI preview; no live wallet signing | Simulated CPMM escrow fixtures | Always available offline; clearly labeled `DEMO` |
| **`YACI`** | Local Yaci DevKit throwaway devnet | Local devnet endpoints via `.env` (`INDEXER_URL` / `OGMIOS_URL`) | Local devnet test wallets only (unsigned CBOR review via `/api/transactions/prepare`) | Local simulated CPMM escrow (`MINSWAP V2: NO-GO` deferred) | Fails closed if blueprint (`blueprint/plutus.json`) or local devnet is absent |
| **`PREPROD`** | Cardano Preprod testnet | Server-side Blockfrost/Koios read-only queries (`/api/cardano/network`, `/api/cardano/vaults`) | **Read-only CIP-30 inspection only**; transaction signing on Preprod/Mainnet is intentionally disabled | No live DEX execution on Preprod (Minswap V2 deferred) | Fails closed to `UNAVAILABLE` if Preprod provider env vars are unconfigured or unreachable |
| **`UNAVAILABLE`** | Unconfigured / offline live dependency | No silent fallback to `DEMO` fixtures when `LIVE` mode or Quant Engine is probed | Disabled | Disabled | Explicit `UNAVAILABLE` badge + inline error/retry notice (fail-closed) |

---

## 3. M07-A Verification Results

All checks were executed on branch `feat/m07a-demo-experience` in `apps/web`:

### Static Analysis, Unit/A11y Tests, and Production Build

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Typecheck** | `npm run typecheck` | **PASS** | 0 TypeScript errors |
| **Lint** | `npm run lint` | **PASS** | 0 ESLint errors |
| **Tests** | `npm run test` | **PASS** | **11/11 test files, 58/58 tests passed** (including 5/5 in `m07a-demo-experience.test.tsx`, 0 `axe-core` accessibility violations) |
| **Build** | `npm run build` | **PASS** | Next.js 16.5.1 (Turbopack) production build succeeded (23 routes generated) |

### 7-Route Live Production Server Check (`next start -p 3107`)

Verified against the compiled production server with 0 server errors:

| # | Route | HTTP Status | 3-Min Demo Guide Rendered | Expected Evidence Badge Rendered |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `/` | `200` | Yes | `DEMO` |
| 2 | `/app` | `200` | Yes | `PREPROD` |
| 3 | `/app/vaults/new` | `200` | Yes | `YACI` |
| 4 | `/app/vaults/vault-ada-iag-02` | `200` | Yes | `YACI` |
| 5 | `/app/vaults/vault-ada-usdm-01/policies` | `200` | Yes | `PREPROD` |
| 6 | `/app/strategy` | `200` | Yes | `UNAVAILABLE` |
| 7 | `/app/activity` | `200` | Yes | `DEMO` |
