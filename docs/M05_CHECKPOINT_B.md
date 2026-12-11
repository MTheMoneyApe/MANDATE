# MANDATE · M05 Checkpoint B · CIP-30 & Live Data Integration

## Baseline & Stacked Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **PR #5 Status at Start:** `OPEN` (`feat/m05a-frontend-foundation` @ `af95a66c885ff960f9768c589361454e019cc40c`)
- **Base Branch / SHA:** `feat/m05a-frontend-foundation` @ `af95a66c885ff960f9768c589361454e019cc40c`
- **Working Branch:** `feat/m05b-wallet-live-integration`
- **File Ownership:** Exclusively inside `apps/web/**` and `docs/M05_CHECKPOINT_B.md`. Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, `experiments/`, `spec/`, or root configuration.

## Independent Verdicts & Evidence Classification

| Domain | Classification | Verdict & Evidence |
|---|---|---|
| Real CIP-30 Browser Wallet Extension | **MOCKED** | No real browser wallet extension is installed in this headless Linux VM. Detection, connection, BigInt CBOR balance/UTxO decoding, rejection (`code: -3`), account change, disconnect race-guard, and `networkId` handling are verified via deterministic CIP-30 test doubles in `cip30-wallet.test.tsx`. Real browser UI verified explicit `"No CIP-30 wallet extension detected"` state. |
| Cardano Preprod Connectivity | **UNVERIFIED / BLOCKED** | Server-side `/api/cardano/network` and `/api/cardano/wallet-verify` are implemented with zero client-side API key exposure (`apps/web/.env.example`), enforcing independent Preprod `network_magic = 1` and UTxO cross-checks so CIP-30 `networkId === 0` is never blindly trusted. No `BLOCKFROST_PREPROD_API_KEY` is provisioned in this environment, so live Preprod returns `UNAVAILABLE`. |
| On-Chain Vault Discovery (Preprod) | **BLOCKED (`VAULT_DEPLOYMENT_UNAVAILABLE`)** | Per `docs/M02_CHECKPOINT_A.md`, M02-A has 0 Preprod deployments (`Preprod continúa NO-GO`). `/api/cardano/vaults` and `LiveMandateAdapter` explicitly return `VAULT_DEPLOYMENT_UNAVAILABLE` and hide DEMO fixtures in LIVE mode (zero silent mock fallback, zero invented policy IDs or addresses). `validateDiscoveredVaultUtxo` is unit-tested against Thread NFT, ABI v1, owner, nonce, `policy_version`, and `PendingRebalance` invariants. |
| M04 Quant Engine API | **MOCKED / BLOCKED (`QUANT_API_UNAVAILABLE`)** | No M04 service or OpenAPI artifact exists in this repository yet. Replaceable `HttpQuantEngineClient` + server-side `/api/quant/{health,proposals,backtest}` proxies + strict `validateQuantProposalResponse()` are implemented and unit-tested (advisory-only, ABI version, 30-observation `HOLD / INSUFFICIENT_HISTORY` gate, Thread NFT, `vault_ref`, nonce, `policy_version`, expiry, BigInt slippage floor). Live `/api/quant/health` probe verified `QUANT_API_UNAVAILABLE` in browser. |
| Transaction Signing (`signTx`) | **BLOCKED (INTENTIONAL — M05-B)** | Unconditionally disabled (`canSign: false`, `SIGNING_DISABLED_M05B`) in `evaluateTxCapabilities()` and UI; CIP-30 `signTx` is never invoked. |
| Transaction Submission (`submitTx`) | **BLOCKED (INTENTIONAL — M05-B)** | Unconditionally disabled (`canSubmit: false`, `SUBMISSION_DISABLED_M05B`) in `evaluateTxCapabilities()` and UI; CIP-30 `submitTx` is never invoked. |

## Gate-by-Gate Summary

- **GATE 0 (Baseline):** Verified PR #5 `OPEN` at `af95a66c885ff960f9768c589361454e019cc40c`, created stacked branch `feat/m05b-wallet-live-integration`, reviewed `AGENTS.md`, `docs/M01_VAULT_SPEC.md`, `docs/M02_CHECKPOINT_A.md`, `docs/M05_CHECKPOINT_A.md`, `on-chain/lib/vault/model.ak`, and `off-chain/src/vault/builders.ts`. Baseline M05-A checks passed (4/4 test files, 9/9 tests).
- **GATE 1 (CIP-30):** Implemented pure-TS BigInt CBOR decoder (`src/lib/wallet/cbor.ts`), read-only CIP-30 connector (`src/lib/wallet/cip30.ts`), `WalletProvider` (`src/components/wallet/wallet-provider.tsx`) with monotonic async-staleness guard (`requestSeqRef`) and account-change detection, and `WalletConnectButton` (`src/components/wallet/wallet-connect-button.tsx`). No auto-reconnect; no signing calls.
- **GATE 2 (Live Adapter):** Implemented `LiveMandateAdapter` (`src/lib/adapters/live-adapter.ts`), `DataSourceProvider` + `DataSourceSwitcher` (`DEMO` / `LIVE` / `STALE` / `UNAVAILABLE`), `LiveStatusStrip` gating out DEMO fixtures whenever `LIVE` is unavailable, `validateDiscoveredVaultUtxo` (`src/lib/domain/vault-validator.ts`), server-side Route Handlers (`/api/cardano/network`, `/api/cardano/wallet-verify`, `/api/cardano/vaults`) using Next.js 16 `connection()`, and `apps/web/.env.example`.
- **GATE 3 (Security):** Implemented fail-closed `evaluateTxCapabilities()` (`src/lib/domain/tx-gate.ts`) and `TxCapabilityGate` UI (`src/components/vault/tx-capability-gate.tsx`). Preserved canonical M01 adversarial slippage vector (`120 tADA * 0.652 * 0.99 = 77,457,600` min atoms accepted; `77,220,000` rejected with `SLIPPAGE_THRESHOLD_BREACH`), `PendingRebalance` locks, `RevokeAgent` vs. escrow recovery distinction, Mainnet block, and unconditional `signTx`/`submitTx` locks.
- **GATE 4 (Quant Engine):** Implemented `HttpQuantEngineClient` + `validateQuantProposalResponse()` (`src/lib/quant/client.ts`), server-side proxies (`/api/quant/health`, `/api/quant/proposals`, `/api/quant/backtest`), and `QuantEngineStatus` UI (`src/components/strategy/quant-engine-status.tsx`).
- **GATE 5 (UI):** Integrated `DataSourceSwitcher`, `WalletConnectButton`, `LiveStatusStrip`, `TxCapabilityGate`, and `QuantEngineStatus` across all 7 M05-A routes while preserving the Swiss institutional design, dark/light themes, responsiveness, and WCAG accessibility.
- **GATE 6 (Verification):** Executed full CLI suite and live browser verification across all 7 routes, dark/light themes, and 4 viewports (360, 390, 768, 1440 px). Browser testing caught and led to fixing an unbound `window.fetch` `Illegal invocation` bug in `LiveMandateAdapter` and `HttpQuantEngineClient` before final verification.

## Verification Commands & Results

All commands executed in `apps/web/`:

| Command | Exit Code | Result |
|---|---:|---|
| `npm ci` | `0` | Clean deterministic install, 0 vulnerabilities |
| `npm run typecheck` | `0` | `tsc --noEmit` — 0 errors |
| `npm run lint` | `0` | `eslint` — 0 errors, 0 warnings |
| `npm run test` | `0` | **7/7 test files, 23/23 tests passed** (9 baseline + 14 new M05-B adversarial tests covering CIP-30, network verification, stale async race, fail-closed tx gate, M01 slippage vector, ABI mismatch, offline providers, Quant API & `< 30` obs HOLD gate, plus `axe-core` WCAG checks) |
| `npm run build` | `0` | Next.js 16.5.1 production build — 22 routes compiled, all 6 `/api/*` routes dynamic (`ƒ`) |

### Real Browser & Responsive Verification (`http://127.0.0.1:3000`)

- **Routes Checked (7/7):** `/`, `/app`, `/app/vaults/new`, `/app/vaults/vault-ada-iag-02`, `/app/vaults/vault-ada-usdm-01/policies`, `/app/strategy`, `/app/activity` — all HTTP 200, **0 console errors**.
- **LIVE Mode Verification (`/app`):** Clicking `LIVE` displayed `VAULT_DEPLOYMENT_UNAVAILABLE` with reason `"No verified MANDATE vault contracts are deployed on Cardano Preprod (M02-A Preprod status: NO-GO)"` and hid all DEMO fixtures (zero silent mock fallback).
- **CIP-30 Modal Verification (`/app`):** Displayed `"No CIP-30 wallet extension detected"` and explicit read-only / signing disabled notice.
- **Quant `/health` Probe (`/app/strategy`):** Displayed `/health -> UNAVAILABLE` with `QUANT_API_UNAVAILABLE`.
- **Dark & Light Themes:** Verified switching cleanly with readable contrast.
- **Responsive Viewports (`/app`):** `360x800`, `390x844`, `768x1024`, `1440x900` — **0px page horizontal overflow** (`hScrollDelta = 0px`; wide data tables scroll cleanly inside `overflow-x-auto` containers).
- **Host-Verified Browser Screenshot Evidence:** `final_step_39.png` (and `final_step_31.png`) captured via browser verifier on `http://127.0.0.1:3000`.
