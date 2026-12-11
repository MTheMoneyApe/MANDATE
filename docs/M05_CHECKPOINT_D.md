# MANDATE · M05 Checkpoint D · Integrated Frontend & E2E Verification

## Baseline & Integration Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **Integration Branch:** `integration/m05d-e2e`
- **Merge Commits:**
  - `818227dca51302b28390bf6679d9f7862600c440` (clean `ort` merge of PR #10 `d007babf4fe86f56860ab245943f3987baf7e124` into PR #11 `a4d256d8`)
  - `68ed98c327c500ac7907e2c02468581bc67bd99d` (clean merge of PR #13 `4c89c3cef3821219258d66b452f14c2c05fb300b` — M06-B Reference Scripts & Preprod readiness)
- **Contract / Off-chain Reference:**
  - PR #9 (`feat/m02d-escrow-lifecycle` @ `1abf0d16c5823db8e4c63b72c240ba04ef0e8455`): ABI v3 + M02-D Escrow (`131/131` Aiken checks, `18/18` Vitest)
  - PR #10 (`feat/m03-dex-feasibility` @ `d007babf4fe86f56860ab245943f3987baf7e124`): Minswap V2 feasibility (`NO-GO`) + `SIMULATED DEX` CPMM (`132/132` Aiken checks, `22/22` Vitest with Yaci)
  - PR #13 (`4c89c3cef3821219258d66b452f14c2c05fb300b`): M06-B Reference Scripts (`vaultScriptSource(deployment, reference)` in `VaultBuilders` & `VaultAdminBuilders`), preserving ABI v3 & vault bytecode unchanged (blueprint SHA-256 `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`)
- **File Ownership:** `apps/web/**`, root `Justfile` (`frontend:` recipe), and `docs/M05_CHECKPOINT_D.md` (plus merge commits `818227dc` and `68ed98c3` on `integration/m05d-e2e`). Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, or `spec/`.

## Summary of M05-D & M06-B Changes (`apps/web/**` & `Justfile`)

1. **CIP-57 Blueprint Loader (`apps/web/src/lib/transactions/blueprint.ts`)**
   - Server-side loader for `blueprint/plutus.json` validating `vault.vault.mint` and `test_escrow.test_escrow.mint` and computing deterministic `blueprintSha256`.
   - Degrades gracefully (`available: false`, `BLUEPRINT_UNAVAILABLE`) when `blueprint/plutus.json` is absent.
2. **M03 `SIMULATED DEX` Domain & UI (`apps/web/src/lib/domain/simulated-dex.ts`, `apps/web/src/components/strategy/simulated-dex-panel.tsx`, `apps/web/src/app/app/strategy/page.tsx`)**
   - Exact BigInt CPMM implementation (`simulatedSwap`, `quoteSimulatedSwap`) matching `off-chain/src/vault/simulated-dex.ts` (fee kept in reserve, default 30 bps).
   - Explicitly labeled `SIMULATED DEX` with `MINSWAP V2: NO-GO`.
3. **M06-B Reference Scripts, Verified Artifacts & Non-Hardcoded Fees (`apps/web/src/lib/transactions/types.ts`, `apps/web/src/lib/transactions/prepare.ts`, `apps/web/src/app/api/transactions/prepare/route.ts`, `apps/web/src/components/vault/tx-review-panel.tsx`)**
   - Preserves ABI v3 and vault bytecode verification across all 11 UI actions mapped to `VaultBuilders`, `VaultAdminBuilders`, and `VaultLifecycleBuilders` (including M06-B `vaultScriptSource(deployment, reference)` metadata).
   - Surfaces **Reference Inputs** (Vault Reference Script UTxO + Oracle Reference Input), **Verified Artifacts** (ABI v3, CIP-57 blueprint SHA-256, script hash, Reference Script status, M06-B MeshJS builder contract), and **Costes / Fee Provenance** cleanly.
   - Enforces non-hardcoded Preprod fees: returns `FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL` (`estimatedFeeLovelace: null`) on Preprod rather than presenting Yaci-observed estimates as real Preprod fees.
   - `/api/transactions/prepare` binds to `loadCompiledBlueprint()` and fails closed (`UNAVAILABLE` / `BLUEPRINT_UNAVAILABLE`) when `blueprint/plutus.json` is missing.
   - `canSign` and `canSubmit` remain unconditionally `false` on Preprod and Mainnet (blocked until M06-C).
4. **Root `Justfile` (`frontend:` & `frontend-build:` recipes)**
   - Updated `frontend:` to perform a reproducible clean-checkout install (`if [ ! -d apps/web/node_modules ]; then npm --prefix apps/web ci; fi`) and start the local Next.js dev server (`npm --prefix apps/web run dev`) on `http://127.0.0.1:3000`.
   - Added independent `frontend-build:` recipe (`if [ ! -d apps/web/node_modules ]; then npm --prefix apps/web ci; fi` followed by `npm --prefix apps/web run build`) without modifying any existing targets.
5. **Adversarial & Regression Tests (`apps/web/src/components/__tests__/m05d-integration.test.ts`)**
   - 12 tests covering M03 CPMM math, CIP-57 blueprint loader & SHA-256, `/api/transactions/prepare` fail-closed `UNAVAILABLE`, M06-B Reference Inputs & `ATTACHED_BYTECODE` fallback, `FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL`, MeshJS builder contracts, and Preprod/Mainnet M06-C signing locks.

## Evidence Matrix

| Area | Status | Evidence |
|---|---|---|
| **Git Integration (`integration/m05d-e2e`)** | **VERIFIED** | Clean merges `818227dca51302b28390bf6679d9f7862600c440` (PR #10 + PR #11) and `68ed98c327c500ac7907e2c02468581bc67bd99d` (PR #13 `4c89c3cef3821219258d66b452f14c2c05fb300b`). |
| **`just frontend-build` Verification** | **VERIFIED** | Executed `just frontend-build` from repo root with `just 1.59.0` (note: Ubuntu apt `just 1.21.0` lacks `{{BOLD}}` built-ins; `just >= 1.37.0` required for existing `cardano-init` targets) — exit 0 (Next.js 16.5.1, 23 routes). |
| **`just frontend` Verification** | **VERIFIED** | Executed `just frontend` from repo root with `just 1.59.0`; reproducible clean-checkout install guard (`npm --prefix apps/web ci` when `node_modules` absent) + local dev server started on `http://127.0.0.1:3000`, all 7 routes returned **HTTP 200**. |
| **Frontend Static Checks (`apps/web`)** | **VERIFIED** | Clean `npm ci` + `npm run typecheck` (exit 0), `npm run lint` (exit 0, 0 errors, 1 pre-existing hook warning), `npm run build` (exit 0, Next.js 16.5.1, 23 routes). |
| **Frontend Unit & Adversarial Tests (`apps/web`)** | **VERIFIED** | `npm run test` (Vitest 5.1.2): **10/10 test files, 57/57 tests passed** (including 12/12 in `m05d-integration.test.ts`). |
| **Live Local Next.js 7-Route Verification** | **VERIFIED** | `just frontend` (`http://127.0.0.1:3000`): all 7 routes returned **HTTP 200** with zero server errors; Reference Inputs, Verified Artifacts (ABI v3 / CIP-57), non-hardcoded fee notice, and `SIMULATED DEX` rendered on Vault Review & Strategy routes. |
| **Frontend Demo / Fixture Data** | **MOCKED** | Dashboard/vault fixture state and `SIMULATED DEX` interactive quote simulator in `apps/web` are explicitly labeled `DEMO DATA` / `SIMULATED DEX` when live chain/blueprint is absent. |
| **Live Yaci DevKit E2E on this VM** | **BLOCKED** | `aiken`, `yaci-cli`/`devkit`, and `blueprint/plutus.json` are not installed/present in this VM environment (Docker v29.10.0 daemon is running, but Aiken compiler and Yaci DevKit are missing). |
| **M03-A / M02-D On-Chain & Yaci E2E Baseline** | **VERIFIED (upstream PR #10)** | Verified on `d007babf`: `132/132` Aiken checks, `22/22` Vitest with Yaci, CIP-57 blueprint SHA-256 `368ab824e8c67139c5f5dae854430e3968ae4327efdd0c1306f76dbff799946f`. |

## Live Next.js Route Verification (`just frontend` @ `http://127.0.0.1:3000`)

| Route | HTTP Status | Reference Inputs | Verified Artifacts / ABI v3 | Fee / Costes Notice | `SIMULATED DEX` | Server Errors |
|---|---:|---:|---:|---:|---:|---:|
| `/` | `200` | N/A | Visible | N/A | N/A | `0` |
| `/app` | `200` | N/A | Visible | Visible | N/A | `0` |
| `/app/vaults/new` | `200` | Visible | Visible | Visible | Visible | `0` |
| `/app/vaults/vault-ada-usdm-01` | `200` | Visible | Visible | Visible | Visible | `0` |
| `/app/vaults/vault-ada-usdm-01/policies` | `200` | Visible | Visible | Visible | Visible | `0` |
| `/app/strategy` | `200` | N/A | Visible | Visible | Visible | `0` |
| `/app/activity` | `200` | N/A | Visible | Visible | N/A | `0` |

## Upstream Yaci E2E Reference (M03-A @ `d007babf`)

Because `aiken` and `yaci-cli` are unavailable in this VM, live Yaci E2E execution is **BLOCKED** here. The exact on-chain Yaci E2E evidence from merged commit `d007babf` (`docs/M03_CHECKPOINT_A.md`) is preserved below for traceability:

- **CIP-57 Blueprint SHA-256:** `368ab824e8c67139c5f5dae854430e3968ae4327efdd0c1306f76dbff799946f` (13 validators)
- **Aiken Suite:** `132/132` checks passed
- **Off-chain Vitest (with Yaci):** `22/22` tests passed (including 6 Yaci integration scenarios)

| Action | Confirmed Tx Hash | Signed Bytes | Fee (lovelace) | ExUnits Mem | ExUnits CPU |
|---|---|---:|---:|---:|---:|
| `create` | `5784f66848c5ba98cbc6e9a3afe69e2d9aeed4c73698991d47f8c16c486e6a06` | 15504 | 892498 | 647359 | 243937730 |
| `vault reference` | `b0530031485ca67ee720064d115a4e99f4ecdbc80f5aeb86ec54814d57d98d38` | 14792 | 806229 | 0 | 0 |
| `test token mint` | `c3827a6600e577d35bf1c95236be8475bcb2200891b3dc79d2d20d65ee9afc26` | 425 | 174081 | 0 | 0 |
| `trade oracle publish` | `c4b3de2daacf60ce633ef48373914d418d67cb98f058175d8645b1f7ee5e74ba` | 3721 | 342968 | 281820 | 105433000 |
| `trade configure` | `cba8637f7d216f0c369ed726d0ac2082b2d8de5e8e42f5cb23c80aac20797915` | 15489 | 906587 | 807821 | 320090442 |
| `trade deposit` | `3f8a5bd1fce5e20e22c4f094f4dae57e2b3c44d424713c57ae902ba0c75d358a` | 15454 | 894282 | 690316 | 264822241 |
| `trade register` | `30b6913c1ae8b89def18623bd7c4f2324df6cb55ac6c58976b615ec9654b0277` | 15541 | 913994 | 867097 | 343641209 |
| `order one submit` | `3370af9957e13ef4fbedf46ea95c63f6895ae42765efc63a88a9e7d15bee465f` | 4368 | 756679 | 2224819 | 878269760 |
| `SIMULATED DEX settle` | `e028f0eef9dd272e697be093837a66f90ca6748ab254406a1f1954913282e9cf` | 3911 | 677338 | 1509470 | 629206197 |
| `order two submit` | `8c1914d3268b98d6c91d4eeefc7ac89cd82c07b9d3b8cc1b0d9fe17f56fcad55` | 4415 | 762507 | 2270131 | 894166099 |
| `order two revoke` | `cb4876ed3b9374619d9452784a23c04f9d6d9d5d1d9398d0b7633053d1ac0575` | 15612 | 897499 | 640174 | 253134079 |
| `order two cancel` | `cc07db804f455d44051940f51e0506bbc36acde87dd1bbeb61cfc4e4896e1849` | 3752 | 650919 | 1283546 | 540618927 |

**Confirmed Balance Reconciliation (M03-A Yaci):**
- **Initial Idle:** Vault `50,000,000` lovelace / `0` token · Escrow `0` · Pool `20,000,000` lovelace / `24,750,000` token
- **After Order 1 Settle (`min_out = 3,960,000`):** Vault `46,000,000` lovelace / `4,114,682` token · Escrow `0` · Pool `24,000,000` lovelace / `20,635,318` token
- **After Order 2 Revoke & Cancel:** Vault `46,000,000` lovelace / `4,114,682` token · Escrow `0` · Pool `24,000,000` lovelace / `20,635,318` token (2 daily trades and `8,000,000` lovelace budget retained)

## Pending Blockers

1. **VM Toolchain for Live Yaci E2E (`BLOCKED`):** `aiken` and `yaci-cli`/`devkit` are not installed in this VM, and `blueprint/plutus.json` is not pre-built. Running `just build` + `CARDANO_INIT_REQUIRE_DEVNET=1 just test` requires an environment with Aiken 1.1.24+, `just >= 1.37.0`, and Yaci DevKit 0.12.0+.
2. **Real DEX Integration (`NO-GO`):** Minswap V2 remains **NO-GO** (incompatible with M02-D vault/escrow continuation and unverified Preprod liquidity/batcher). Only `SIMULATED DEX` is **GO** for local devnet testing.
3. **Preprod & Mainnet Execution (`NO-GO` — blocked until M06-C):** Both remain unconditionally blocked (`canSign=false`, `canSubmit=false`; `BLUEPRINT_UNAVAILABLE` / `VAULT_DEPLOYMENT_UNAVAILABLE` / `FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL`) until M06-C Preprod deployment & evaluation is completed.
4. **M04 Quant Engine Service (`BLOCKED`):** Not yet deployed (`QUANT_API_UNAVAILABLE`).
