# MANDATE M07-B — Wallet QA Readiness & 8-Step Demo Walkthrough

**Branch:** `feat/m07b-wallet-demo`  
**Base Branch (PR #16):** `integration/mandate-release-candidate` (`4e669434b77827030aa6ebae2b5493f409901060`)  
**Scope:** `apps/web/**` and `docs/M07_WALLET_DEMO.md` only (no contract, off-chain builder, or Quant Engine changes; no merge; no production deployment).

---

## 1. Preview URL & Railway Quant Engine Health Verification

Probed Vercel Preview deployment `https://mandate-4yjv398uk-astrym.vercel.app`:

| Target | HTTP Status | Observed Result |
|---|---|---|
| `GET /api/quant/health` | `302` | Redirected to `https://vercel.com/sso-api?...` (`Protected by Vercel Authentication`; no JSON body accessible without Vercel SSO session) |
| `/` | `302` | Protected by Vercel Authentication |
| `/app` | `302` | Protected by Vercel Authentication |
| `/app/vaults/new` | `302` | Protected by Vercel Authentication |
| `/app/vaults/vault-ada-iag-02` | `302` | Protected by Vercel Authentication |
| `/app/vaults/vault-ada-usdm-01/policies` | `302` | Protected by Vercel Authentication |
| `/app/strategy` | `302` | Protected by Vercel Authentication |
| `/app/activity` | `302` | Protected by Vercel Authentication |

**Local Production Server Verification (`http://127.0.0.1:3107`, `next start`):**
- All 7 routes returned **HTTP 200** with **0 server errors**, dark/light theme tokens (`bg-canvas` / `dark`) and responsive breakpoints (`sm:` / `md:` / `lg:`) verified:
  - `/` — HTTP 200 (55,927 bytes)
  - `/app` — HTTP 200 (94,937 bytes)
  - `/app/vaults/new` — HTTP 200 (48,035 bytes)
  - `/app/vaults/vault-ada-iag-02` — HTTP 200 (82,744 bytes)
  - `/app/vaults/vault-ada-usdm-01/policies` — HTTP 200 (54,738 bytes)
  - `/app/strategy` — HTTP 200 (78,488 bytes)
  - `/app/activity` — HTTP 200 (47,911 bytes)
- Local `GET /api/quant/health` without `MANDATE_QUANT_API_URL` fails closed as expected:
  - `HTTP 200`: `{"status":"UNAVAILABLE","reason":"QUANT_API_UNAVAILABLE: MANDATE_QUANT_API_URL is not configured on the server."}`

---

## 2. Real CIP-30 Wallet QA Status

- **Verdict:** **`BLOCKED`**
- **Reason:** This environment is a headless Linux VM (`/usr/bin/google-chrome` is present without an interactive browser profile or any installed CIP-30 wallet extensions such as Eternl, Lace, or Vespr). Real browser extension injection (`window.cardano.*`) and manual Preprod read-only connection QA must be executed in a desktop browser with a real CIP-30 extension installed.
- **Automated CIP-30 coverage:** `apps/web/src/components/__tests__/cip30-wallet.test.tsx` (4/4 passing) validates CIP-30 provider discovery, read-only Preprod inspection, and unconditional signing/submission lockout.

---

## 3. Complete 8-Step Vault Lifecycle Walkthrough

Implemented in `apps/web/src/components/layout/demo-tour-bar.tsx` and wired into `apps/web/src/components/layout/app-shell.tsx`:

| Step | Stage | Route | Purpose |
|---|---|---|---|
| 1 | **Create Vault** | `/app/vaults/new` | Initialize owner-custodied Vault NFT & datum |
| 2 | **Deposit** | `/app/vaults/vault-ada-iag-02` | Fund vault UTxO with ADA or native assets |
| 3 | **Policy** | `/app/vaults/vault-ada-usdm-01/policies` | Set drift, slippage, max-trade, and cooldown bounds |
| 4 | **Agent** | `/app/vaults/vault-ada-usdm-01/policies` | Register bounded delegate key (no withdrawal rights) |
| 5 | **Proposal** | `/app/strategy` | Inspect advisory Quant rebalance proposal |
| 6 | **Rebalance** | `/app/strategy` | Simulate bounded swap via SIMULATED DEX CPMM |
| 7 | **Revoke** | `/app/vaults/vault-ada-usdm-01/policies` | Owner revokes agent key or cancels proposal |
| 8 | **Recovery** | `/app/activity` | Owner full-custody withdrawal & audit trail |

---

## 4. Execution Environment Matrix (`DEMO`, `YACI`, `PREPROD`, `UNAVAILABLE`)

| Mode | Badge | Behavior & Safety Boundary |
|---|---|---|
| **`DEMO`** | `demo` | Fixture-backed guided walkthrough. No real funds, no on-chain signing. |
| **`YACI`** | `info` | Isolated local Yaci DevKit test-wallet tx prep only when devnet + CIP-57 blueprint are verified. |
| **`PREPROD`** | `warning` | Read-only CIP-30 wallet inspection & Preprod queries. Signing and submission unconditionally disabled (`canSign=false`, `canSubmit=false`). |
| **`UNAVAILABLE`** | `critical` | Fail-closed state when blueprint, provider, or Quant backend is unreachable. No silent mock fallback. |

### Quant Engine Backend Availability vs. Authenticated On-Chain Market/Oracle Data

In `apps/web/src/components/strategy/quant-engine-status.tsx`, when `/api/quant/health` returns `LIVE`, the UI renders two distinct, non-conflated signals:
1. **`BACKEND LIVE`** — *Quant Engine Backend Availability: LIVE*: confirms the advisory Quant Engine HTTP service responded to `/api/quant/health`.
2. **`MARKET/ORACLE DATA: NOT AUTHENTICATED`** — *Authenticated On-Chain Market/Oracle Data: NOT VERIFIED*: explicitly states that backend health does not certify authenticated on-chain market prices or oracle feeds; quotes remain advisory/simulated (`SIMULATED DEX`; Minswap V2 NO-GO).

---

## 5. Preprod / Mainnet Signing Lock & Verification Results

- **Preprod & Mainnet Signing/Submission Lock:** Unconditionally disabled (`canSign=false`, `canSubmit=false`). UI displays `Preprod/Mainnet signTx=OFF` in the guided lifecycle bar and enforces the gate across wallet and transaction modules.
- **Verification (`apps/web`):**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS**
  - `npm run test`: **PASS** — **11/11 test files, 63/63 tests passed** (including 5 new M07-B tests in `src/components/__tests__/m07b-demo-and-quant.test.tsx`)
  - `npm run build`: **PASS** — Next.js 16.5.1 (Turbopack), **23/23 static pages generated**
  - Local 7-route production verification: **7/7 HTTP 200, 0 server errors**
