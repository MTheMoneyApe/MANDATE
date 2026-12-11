# MANDATE · M05 Checkpoint B · CIP-30, Live Data & Security Hardening

## Baseline & Stacked Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **PR #5 Status at Start:** `OPEN` (`feat/m05a-frontend-foundation` @ `af95a66c885ff960f9768c589361454e019cc40c`)
- **ABI Reference:** PR #6 (`feat/m02b-owner-agent-policy` @ `656883052e4188dd0bfd3d1e33092da93f7135fe`) — **ABI v2**
- **Working Branch:** `feat/m05b-wallet-live-integration` (PR #7 against `feat/m05a-frontend-foundation`)
- **File Ownership:** Exclusively inside `apps/web/**` and `docs/M05_CHECKPOINT_B.md`. Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, `experiments/`, `spec/`, or root configuration.

## P0 Security Hardening Summary

| P0 Fix | Implementation | Verification Evidence |
|---|---|---|
| **P0-1 · Maintained Cardano CBOR Library** | Replaced custom CBOR parser in `apps/web/src/lib/wallet/cbor.ts` with `@meshsdk/core-cst@2.0.1` (`Serialization.Value.fromCbor`, `Serialization.TransactionUnspentOutput.fromCbor`, `Address.fromBytes`). Preserves arbitrary-precision `bigint` (> `Number.MAX_SAFE_INTEGER`) and rejects malformed hex, truncated CBOR, trailing bytes, and invalid addresses. | **VERIFIED** (`security-hardening.test.ts` + `cip30-wallet.test.tsx`) |
| **P0-2 · Full Unspent Preprod UTxO Verification** | Hardened `POST /api/cardano/wallet-verify` + `src/lib/wallet/preprod-verify.ts` to query Blockfrost Preprod `/addresses/{addressBech32}/utxos` with 8s timeout and 16 KiB body cap, requiring exact match on `tx_hash`, `output_index`, `addressBech32`, exact BigInt `lovelace` + native asset quantities, and currently **UNSPENT** state. | **VERIFIED (unit/adversarial)** / **BLOCKED (live Preprod key unconfigured)** |
| **P0-3 · Fail-Closed Mandatory Tx Gate** | Hardened `src/lib/domain/tx-gate.ts` so omitted/optional parameters NEVER bypass mandatory security checks: missing `vaultDatum` (`VAULT_DATUM_MISSING`), missing `vaultIdentity` (`VAULT_IDENTITY_MISSING`), missing `proposalIntent` (`PROPOSAL_MISSING`), missing/unverified oracle (`ORACLE_UNAUTHENTICATED`), missing/low history (`INSUFFICIENT_HISTORY`), and missing owner auth (`OWNER_AUTHORIZATION_REQUIRED`) all block preparation fail-closed. `canSign` and `canSubmit` remain unconditionally `false`. | **VERIFIED** (`security-hardening.test.ts` + `tx-gate-and-live.test.ts`) |
| **P0-4 · ABI v2 Alignment (PR #6 `65688305`)** | Updated `src/lib/types/m01.ts`, `src/lib/domain/vault-validator.ts`, `src/lib/domain/tx-gate.ts`, `src/app/api/cardano/vaults/route.ts`, `mock-data.ts`, and `create-vault-wizard.tsx` to **ABI v2** (`VaultDatum.version === 2`, `VaultPolicy.max_trade_bps` in `1..10_000`, `VaultPolicy.cooldown_ms >= 0`). Added canonical Plutus Data serializer/hasher (`src/lib/domain/abi-v2.ts`) using `@meshsdk/core-cst` `toPlutusData`/`resolveDataHash`, verified byte-for-byte against PR #6 reference hash `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`. ABI v1 is explicitly rejected. | **VERIFIED** (`security-hardening.test.ts` + `tx-gate-and-live.test.ts`) |
| **P0-5 · Quant Proxy Hardening** | Added `src/lib/quant/server-guard.ts` and hardened `/api/quant/{health,proposals,backtest}` with 16 KiB request limit (HTTP 413), 64 KiB response limit (HTTP 502), 8s upstream timeout (HTTP 504 `QUANT_API_TIMEOUT`), strict request/response schema allowlists, controlled error JSON, and explicit rejection of any client-declared oracle data (HTTP 400 `CLIENT_ORACLE_DATA_FORBIDDEN`). | **VERIFIED (unit/adversarial)** / **BLOCKED (M04 backend not deployed)** |

## Independent Verdicts & Evidence Classification

| Domain | Classification | Verdict & Evidence |
|---|---|---|
| Real CIP-30 Browser Wallet Extension | **MOCKED** | No browser wallet extension is installed in this headless Linux VM. Detection, explicit connection, `@meshsdk/core-cst` BigInt CBOR decoding, rejection (`code: -3`), account change, disconnect race-guard, and `networkId` handling are verified via deterministic CIP-30 test doubles. |
| Cardano Preprod Connectivity | **UNVERIFIED / BLOCKED** | Server-side `/api/cardano/network` and `/api/cardano/wallet-verify` enforce independent Preprod verification with zero client-side key exposure. No `BLOCKFROST_PREPROD_API_KEY` is provisioned in this environment, so live Preprod fails closed (`UNAVAILABLE`). |
| On-Chain Vault Discovery (Preprod) | **BLOCKED (`VAULT_DEPLOYMENT_UNAVAILABLE`)** | PR #6 (`docs/M02_CHECKPOINT_B.md`) confirms `Preprod: 0 pruebas y 0 despliegues`. `/api/cardano/vaults` and `LiveMandateAdapter` require ABI v2 manifests, return `VAULT_DEPLOYMENT_UNAVAILABLE`, and hide DEMO fixtures in `LIVE` mode. |
| M04 Quant Engine API | **MOCKED / BLOCKED (`QUANT_API_UNAVAILABLE`)** | No M04 service or OpenAPI artifact exists in this repository yet. Client + hardened server proxy enforce advisory-only, `< 30` observations `HOLD / INSUFFICIENT_HISTORY`, size/timeout caps, and no client-declared oracle data; live `/api/quant/health` returns `QUANT_API_UNAVAILABLE`. |
| Transaction Signing (`signTx`) | **BLOCKED (INTENTIONAL — M05-B)** | Unconditionally disabled (`canSign: false`, `SIGNING_DISABLED_M05B`). |
| Transaction Submission (`submitTx`) | **BLOCKED (INTENTIONAL — M05-B)** | Unconditionally disabled (`canSubmit: false`, `SUBMISSION_DISABLED_M05B`). |

## Verification Commands & Results

All commands executed cleanly inside `apps/web/`:

| Command | Exit Code | Result |
|---|---:|---|
| `npm ci` | `0` | Clean deterministic install (623 packages, `@meshsdk/core-cst@2.0.1`, 0 vulnerabilities) |
| `npm run typecheck` | `0` | `tsc --noEmit` — 0 errors |
| `npm run lint` | `0` | `eslint` — 0 errors, 0 warnings |
| `npm run test` | `0` | **8/8 test files, 36/36 tests passed** (including 13 new P0 adversarial tests, exact PR #6 ABI v2 PlutusData hash vector `cd67a9c8...78cfcfe4`, canonical M01 slippage vector `77,457,600` vs `77,220,000`, and `axe-core` WCAG checks) |
| `npm run build` | `0` | Next.js 16.5.1 production build — 22 routes compiled, all 6 `/api/*` routes dynamic (`ƒ`) |

## Pending Blockers (External to M05-B)

1. **Preprod Vault Deployment (M02/M03):** No ABI v2 vault contracts are deployed on Cardano Preprod (`VAULT_DEPLOYMENT_UNAVAILABLE`).
2. **Preprod Provider Credentials:** `BLOCKFROST_PREPROD_API_KEY` must be configured server-side in `.env.local` for live Preprod verification.
3. **M04 Quant Engine Service:** `MANDATE_QUANT_API_URL` / M04 service deployment is required for live advisory proposals and backtests (`QUANT_API_UNAVAILABLE`).
4. **Real Browser CIP-30 Wallet QA:** Requires manual desktop browser verification with a Preprod-funded Eternl/Lace/VESPR extension.
