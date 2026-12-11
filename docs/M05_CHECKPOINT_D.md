# MANDATE · M05 Checkpoint D · Integrated Frontend & E2E Verification

## Baseline & Integration Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **Integration Branch:** `integration/m05d-e2e`
- **Merge Commit:** `818227dca51302b28390bf6679d9f7862600c440` (clean `ort` merge of PR #10 `d007babf4fe86f56860ab245943f3987baf7e124` into PR #11 `a4d256d8`)
- **Contract / Off-chain Reference:**
  - PR #9 (`feat/m02d-escrow-lifecycle` @ `1abf0d16c5823db8e4c63b72c240ba04ef0e8455`): ABI v3 + M02-D Escrow (`131/131` Aiken checks, `18/18` Vitest)
  - PR #10 (`feat/m03-dex-feasibility` @ `d007babf4fe86f56860ab245943f3987baf7e124`): Minswap V2 feasibility (`NO-GO`) + `SIMULATED DEX` CPMM (`132/132` Aiken checks, `22/22` Vitest with Yaci)
- **File Ownership:** Exclusively `apps/web/**` and `docs/M05_CHECKPOINT_D.md` (plus merge commit `818227dc` on `integration/m05d-e2e`). Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, `spec/`, or root configuration.

## Summary of M05-D Changes (`apps/web/**`)

1. **CIP-57 Blueprint Loader (`apps/web/src/lib/transactions/blueprint.ts`)**
   - Server-side loader for `blueprint/plutus.json` validating `vault.vault.mint` and `test_escrow.test_escrow.mint`.
   - Degrades gracefully (`available: false`, `BLUEPRINT_UNAVAILABLE`) when `blueprint/plutus.json` is absent.
2. **M03 `SIMULATED DEX` Domain & UI (`apps/web/src/lib/domain/simulated-dex.ts`, `apps/web/src/components/strategy/simulated-dex-panel.tsx`, `apps/web/src/app/app/strategy/page.tsx`)**
   - Exact BigInt CPMM implementation (`simulatedSwap`, `quoteSimulatedSwap`) matching `off-chain/src/vault/simulated-dex.ts` (fee kept in reserve, default 30 bps).
   - Explicitly labeled `SIMULATED DEX` with `MINSWAP V2: NO-GO`.
3. **MeshJS Builder Contract & Fail-Closed Preparation (`apps/web/src/lib/transactions/types.ts`, `apps/web/src/lib/transactions/prepare.ts`, `apps/web/src/app/api/transactions/prepare/route.ts`, `apps/web/src/components/vault/tx-review-panel.tsx`)**
   - Maps all 11 UI actions to exact `off-chain/src/vault/` MeshJS builders (`VaultBuilders`, `VaultAdminBuilders`, `VaultLifecycleBuilders`).
   - `/api/transactions/prepare` binds to `loadCompiledBlueprint()` and fails closed (`UNAVAILABLE` / `BLUEPRINT_UNAVAILABLE`) when `blueprint/plutus.json` is missing.
   - `canSign` and `canSubmit` remain unconditionally `false` on Preprod and Mainnet.
4. **Adversarial & Regression Tests (`apps/web/src/components/__tests__/m05d-integration.test.ts`)**
   - 8 new tests covering M03 CPMM math, CIP-57 blueprint loader, `/api/transactions/prepare` fail-closed `UNAVAILABLE`, MeshJS builder contracts, and Preprod/Mainnet signing locks.

## Evidence Matrix

| Area | Status | Evidence |
|---|---|---|
| **Git Integration (`integration/m05d-e2e`)** | **VERIFIED** | Clean `ort` merge `818227dca51302b28390bf6679d9f7862600c440` combining PR #11 (`a4d256d8`) and PR #10 (`d007babf`). |
| **Frontend Static Checks (`apps/web`)** | **VERIFIED** | `npm run typecheck` (exit 0), `npm run lint` (exit 0, 0 errors, 1 pre-existing hook warning), `npm run build` (exit 0, Next.js 16.5.1, 23 routes). |
| **Frontend Unit & Adversarial Tests (`apps/web`)** | **VERIFIED** | `npm run test` (Vitest 5.1.2): **10/10 test files, 53/53 tests passed** (including 8 new M05-D tests). |
| **Live Local Next.js 7-Route Verification** | **VERIFIED** | `next start -p 3099`: all 7 routes returned **HTTP 200** with zero server errors; `SIMULATED DEX` rendered on `/app/strategy`, `/app/vaults/new`, `/app/vaults/vault-ada-usdm-01`, and `/app/vaults/vault-ada-usdm-01/policies`. |
| **Frontend Demo / Fixture Data** | **MOCKED** | Dashboard/vault fixture state and `SIMULATED DEX` interactive quote simulator in `apps/web` are explicitly labeled `DEMO DATA` / `SIMULATED DEX` when live chain/blueprint is absent. |
| **Live Yaci DevKit E2E on this VM** | **BLOCKED** | `just`, `aiken`, `yaci-cli`/`devkit`, and `blueprint/plutus.json` are not installed/present in this VM environment (Docker v29.10.0 daemon is running, but Aiken compiler and Yaci DevKit are missing). |
| **M03-A / M02-D On-Chain & Yaci E2E Baseline** | **VERIFIED (upstream PR #10)** | Verified on `d007babf`: `132/132` Aiken checks, `22/22` Vitest with Yaci, CIP-57 blueprint SHA-256 `368ab824e8c67139c5f5dae854430e3968ae4327efdd0c1306f76dbff799946f`. |

## Live Next.js Route Verification (`next start -p 3099`)

| Route | HTTP Status | `SIMULATED DEX` Label | Server Errors |
|---|---:|---:|---:|
| `/` | `200` | N/A (Landing) | `0` |
| `/app` | `200` | N/A (Dashboard) | `0` |
| `/app/vaults/new` | `200` | Visible (1 match) | `0` |
| `/app/vaults/vault-ada-usdm-01` | `200` | Visible (1 match) | `0` |
| `/app/vaults/vault-ada-usdm-01/policies` | `200` | Visible (1 match) | `0` |
| `/app/strategy` | `200` | Visible (1 match) | `0` |
| `/app/activity` | `200` | N/A (Activity) | `0` |

## Upstream Yaci E2E Reference (M03-A @ `d007babf`)

Because `aiken`, `just`, and `yaci-cli` are unavailable in this VM, live Yaci E2E execution is **BLOCKED** here. The exact on-chain Yaci E2E evidence from merged commit `d007babf` (`docs/M03_CHECKPOINT_A.md`) is preserved below for traceability:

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

1. **VM Toolchain for Live Yaci E2E (`BLOCKED`):** `just`, `aiken`, and `yaci-cli`/`devkit` are not installed in this VM, and `blueprint/plutus.json` is not pre-built. Running `just build` + `CARDANO_INIT_REQUIRE_DEVNET=1 just test` requires an environment with Aiken 1.1.24+, `just`, and Yaci DevKit 0.12.0+.
2. **Real DEX Integration (`NO-GO`):** Minswap V2 remains **NO-GO** (incompatible with M02-D vault/escrow continuation and unverified Preprod liquidity/batcher). Only `SIMULATED DEX` is **GO** for local devnet testing.
3. **Preprod & Mainnet Execution (`NO-GO`):** Both remain **NO-GO** (`BLUEPRINT_UNAVAILABLE` / `VAULT_DEPLOYMENT_UNAVAILABLE`; signing and submission unconditionally disabled).
4. **M04 Quant Engine Service (`BLOCKED`):** Not yet deployed (`QUANT_API_UNAVAILABLE`).
