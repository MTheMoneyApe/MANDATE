# MANDATE · M05 Checkpoint B · CIP-30, Security Hardening & ABI v3 Synchronization

## Baseline & Stacked Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **Base Branch / PR:** Stacked on PR #5 (`feat/m05a-frontend-foundation` @ `af95a66c885ff960f9768c589361454e019cc40c`)
- **ABI v3 Reference:** PR #8 (`feat/m02c-oracle-execution-guards` @ `3e18df0450f3412e811e708c2f7b72504d9a1475` — 110/110 Aiken checks, 15/15 Vitest)
- **Working Branch:** `feat/m05b-wallet-live-integration` (PR #7 against `feat/m05a-frontend-foundation`)
- **File Ownership:** Exclusively inside `apps/web/**` and `docs/M05_CHECKPOINT_B.md`. Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, `experiments/`, `spec/`, or root configuration.

## Security Hardening & ABI v3 Synchronization Summary

| Gate | Implementation | Status / Evidence |
|---|---|---|
| **GATE 1 · Security Hardening** | - Replaced custom CBOR parser with `@meshsdk/core-cst@2.0.1` (`src/lib/wallet/cbor.ts`) preserving arbitrary-precision `bigint` (> `Number.MAX_SAFE_INTEGER`) and rejecting malformed hex, truncated CBOR, trailing bytes, and invalid addresses.<br>- Hardened `POST /api/cardano/wallet-verify` + `src/lib/wallet/preprod-verify.ts` to verify full **unspent** Preprod UTxOs (`tx_hash`, `output_index`, `addressBech32`, exact BigInt `lovelace` & native assets).<br>- Hardened `src/lib/domain/tx-gate.ts` so omitted/optional parameters never bypass mandatory checks (`VAULT_DATUM_MISSING`, `VAULT_IDENTITY_MISSING`, `PROPOSAL_MISSING`, `ORACLE_UNAUTHENTICATED`, `INSUFFICIENT_HISTORY`, `OWNER_AUTHORIZATION_REQUIRED`).<br>- Hardened `/api/quant/{health,proposals,backtest}` via `src/lib/quant/server-guard.ts` (16 KiB request cap HTTP 413, 64 KiB response cap HTTP 502, 8s timeout HTTP 504 `QUANT_API_TIMEOUT`, schema allowlists, and HTTP 400 `CLIENT_ORACLE_DATA_FORBIDDEN` blocking client-declared oracle data). | **VERIFIED** (`security-hardening.test.ts`, `cip30-wallet.test.tsx`, `tx-gate-and-live.test.ts`, `quant-client.test.ts`) |
| **GATE 2 · ABI v3 Synchronization (PR #8 `3e18df04`)** | - Synchronized `src/lib/types/m01.ts`, `src/lib/domain/vault-validator.ts`, `src/lib/domain/tx-gate.ts`, `src/app/api/cardano/vaults/route.ts`, `mock-data.ts`, and `create-vault-wizard.tsx` to **ABI v3**: `VaultDatum.version === 3`, persistent `last_execution_end_ms: PosixMs | null`, `FeedDatum { updater, observation }`, `max_trade_bps` against offered-asset inventory, and `cooldown_ms`.<br>- ABI v1 and ABI v2 datums are explicitly rejected.<br>- Implemented canonical Plutus Data serialization & hashing in `src/lib/domain/abi-v3.ts` using `@meshsdk/core-cst` (`toPlutusData`, `resolveDataHash`), verified **byte-for-byte** against both PR #8 Aiken/Mesh vectors:<br>  • `VaultPolicy`: `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`<br>  • `VaultDatum` v3: `4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f` | **VERIFIED** (`security-hardening.test.ts` + `tx-gate-and-live.test.ts`) |
| **GATE 3 · ABI v3 UX** | - Updated **Policy Editor** (`policy-editor.tsx`) with `max_trade_bps` and `cooldown_ms` inputs + live Cooldown Remaining, Available Daily Budget, and Last Execution Window End strip.<br>- Updated **Security Inspector** (`security-controls.tsx`) with ABI v3 live guardrails strip (Cooldown Remaining, Available Budget, Agent Validity, Oracle Freshness, Free vs. Committed capital) and `COOLDOWN_ACTIVE` state simulation.<br>- Updated **Strategy Dashboard** (`/app/strategy`) with the ABI v3 Execution Guardrails matrix across vaults and `ESCROW: M02_D_PENDING` status.<br>- Preserved Swiss institutional design and explicit `DEMO` vs `LIVE` separation (zero silent mock fallback). | **VERIFIED** (all 7 routes verified in real browser, 0 console errors) |
| **GATE 4 · M02-D Escrow Readiness** | - Added forward-compatible M02-D escrow interfaces in `src/lib/types/escrow.ts` (`M02_D_PENDING_ESCROW_READINESS`, `EscrowOrderSummary`, `EscrowAdapter`) without inventing final escrow datum/redeemer ABI.<br>- `canSign` (`SIGNING_DISABLED_M05B`) and `canSubmit` (`SUBMISSION_DISABLED_M05B`) remain unconditionally `false`. Preprod remains **NO-GO**. | **VERIFIED** |

## Independent Verdicts & Evidence Classification

| Domain | Classification | Verdict & Evidence |
|---|---|---|
| Real CIP-30 Browser Wallet Extension | **MOCKED** | No browser wallet extension is installed in this headless Linux VM. Detection, explicit connection, `@meshsdk/core-cst` BigInt CBOR decoding, rejection (`code: -3`), account change, disconnect race-guard, and `networkId` handling are verified via deterministic CIP-30 test doubles. |
| Cardano Preprod Connectivity | **UNVERIFIED / BLOCKED** | Server-side `/api/cardano/network` and `/api/cardano/wallet-verify` enforce independent Preprod verification with zero client-side key exposure. No `BLOCKFROST_PREPROD_API_KEY` is provisioned in this environment, so live Preprod fails closed (`UNAVAILABLE`). |
| On-Chain Vault Discovery (Preprod) | **BLOCKED (`VAULT_DEPLOYMENT_UNAVAILABLE`)** | PR #8 (`docs/M02_CHECKPOINT_C.md`) confirms `Preprod y Mainnet siguen NO-GO. No se realizaron despliegues.` `/api/cardano/vaults` and `LiveMandateAdapter` require ABI v3 manifests, return `VAULT_DEPLOYMENT_UNAVAILABLE`, and hide DEMO fixtures in `LIVE` mode. |
| M04 Quant Engine API | **MOCKED / BLOCKED (`QUANT_API_UNAVAILABLE`)** | No M04 service or OpenAPI artifact exists in this repository yet. Client + hardened server proxy enforce advisory-only, `< 30` observations `HOLD / INSUFFICIENT_HISTORY`, size/timeout caps, and no client-declared oracle data; live `/api/quant/health` returns `QUANT_API_UNAVAILABLE`. |
| M02-D Escrow & Delegated Execution | **BLOCKED (`M02_D_PENDING`)** | M02-D escrow validator and DEX adapter ABI are pending implementation; `canSign` and `canSubmit` are unconditionally disabled. |

## Verification Commands & Results

All commands executed cleanly inside `apps/web/`:

| Command | Exit Code | Result |
|---|---:|---|
| `npm ci` | `0` | Clean deterministic install (623 packages, `@meshsdk/core-cst@2.0.1`, 0 vulnerabilities) |
| `npm run typecheck` | `0` | `tsc --noEmit` — 0 errors |
| `npm run lint` | `0` | `eslint` — 0 errors, 0 warnings |
| `npm run test` | `0` | **8/8 test files, 37/37 tests passed** (including exact PR #8 ABI v3 `VaultPolicy` + `VaultDatum` v3 PlutusData hash vectors, `FeedDatum` validation, persistent `last_execution_end_ms` cooldown, offered-asset `max_trade_bps`, canonical M01/M02-C slippage vector `77,457,600` vs `77,220,000`, full unspent Preprod UTxO verification, Quant proxy guardrails, and `axe-core` WCAG checks) |
| `npm run build` | `0` | Next.js 16.5.1 production build — 22 routes compiled, all 6 `/api/*` routes dynamic (`ƒ`) |

### Real Browser Verification (`http://127.0.0.1:3000`, 1440x900)

- **All 7 routes verified HTTP 200, 0 console errors:** `/`, `/app`, `/app/vaults/new`, `/app/vaults/vault-ada-iag-02`, `/app/vaults/vault-ada-usdm-01/policies`, `/app/strategy`, `/app/activity`.
- Confirmed sidebar `M02-C · ABI V3` & `signTx / submitTx DISABLED`, Vault Details ABI v3 live guardrails strip (`Cooldown Remaining 40s`, `Available Budget 3,000 ADA`, `Oracle Freshness Fresh (31s)`, `Free / Committed $51,164.00 / $5,218.61`), Policy Editor ABI v3 inputs (`max_trade_bps`, `cooldown_ms`) and live strip, and Strategy Dashboard `ESCROW: M02_D_PENDING` + ABI v3 Execution Guardrails table.
- Host-verified screenshot evidence: `final_step_15.png`.

## Pending Blockers (External to M05-B)

1. **M02-D Escrow Validator & Preprod Deployment:** Delegated execution and Preprod remain **NO-GO** (`VAULT_DEPLOYMENT_UNAVAILABLE`, `M02_D_PENDING`).
2. **Preprod Provider Credentials:** `BLOCKFROST_PREPROD_API_KEY` must be configured server-side in `.env.local` for live Preprod verification.
3. **M04 Quant Engine Service:** `MANDATE_QUANT_API_URL` / M04 deployment is required for live advisory proposals and backtests (`QUANT_API_UNAVAILABLE`).
4. **Real Browser CIP-30 Wallet QA:** Requires a desktop browser with a Preprod-funded Eternl/Lace/VESPR extension (`MOCKED` in headless VM).
