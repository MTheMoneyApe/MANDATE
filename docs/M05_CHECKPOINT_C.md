# MANDATE · M05 Checkpoint C · Smart Vault Transaction Integration

## Baseline & Stacked Branch

- **Repository:** `MTheMoneyApe/MANDATE`
- **Base Branch / PR:** Stacked on PR #7 (`feat/m05b-wallet-live-integration` @ `fda9254e60cee9ba75233e8264798bd74895efbd`, `OPEN`)
- **Contract Reference:** PR #9 (`feat/m02d-escrow-lifecycle` @ `1abf0d16c5823db8e4c63b72c240ba04ef0e8455` — ABI v3 + M02-D Escrow, 131/131 Aiken checks, 18/18 Vitest)
- **Working Branch:** `feat/m05c-vault-transactions`
- **File Ownership:** Exclusively inside `apps/web/**` and `docs/M05_CHECKPOINT_C.md`. Zero modifications to `on-chain/`, `off-chain/`, `devnet/`, `experiments/`, `spec/`, or root configuration.

## Builder & Dependency Contract (No Unsafe Logic Duplication)

- `apps/web` consumes the exact same maintained Cardano serialization toolkit (`@meshsdk/core-cst@2.0.1`) used by `off-chain/` (`Mesh core 2.0.1`).
- On-chain financial rules are NOT duplicated in UI components; all preparation checks delegate to the verified M01/M02-C/M02-D domain layer (`policy-math.ts`, `tx-gate.ts`, `abi-v3.ts`, `vault-validator.ts`).
- When M02-D is merged to `main` and a shared CIP-57 `blueprint/plutus.json` is built via `just build`, server-side `/api/transactions/prepare` can bind directly to the compiled blueprint and `off-chain/src/vault/{builders,admin,lifecycle}.ts` without changing the frontend review contract.

## Gate-by-Gate Summary & Evidence

| Gate | Implementation | Classification / Evidence |
|---|---|---|
| **GATE 0 · Baseline** | Verified PR #7 `OPEN` @ `fda9254`, inspected PR #9 (`1abf0d16`) `model.ak`, `abi.test.ts`, `lifecycle.ts`, and `docs/M02_CHECKPOINT_D.md`, created stacked branch `feat/m05c-vault-transactions`. | **VERIFIED** |
| **GATE 1 · M02-D Escrow ABI & Regression Vectors** | Replaced provisional escrow interfaces in `src/lib/types/escrow.ts` with real PR #9 `EscrowDatum` and `EscrowAction` (`OpenOrder = 0`, `ResolveOrder = 1`). Added `deriveOrderMarkerName`, `buildEscrowDatumData`, and `hashEscrowDatum` to `src/lib/domain/abi-v3.ts`. Verified exact PR #9 order marker vector byte-for-byte:<br>• `markerName(55..55#1, 0)` = `da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994`<br>• `VaultPolicy` = `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`<br>• `VaultDatum` v3 = `4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f` | **VERIFIED** (`vault-transactions.test.ts` + `security-hardening.test.ts`) |
| **GATE 2 · Admin & Lifecycle Preparation (8 actions)** | Implemented `prepareVaultTransaction()` (`src/lib/transactions/prepare.ts`) and `POST /api/transactions/prepare` covering `CreateVault`, `Deposit`, `RegisterAgent`, `RotateAgent` (mapped to `UpdatePolicy`), `UpdatePolicy`, `RevokeAgent`, `EmergencyWithdraw`, and `CloseVault`. Preserves Thread NFT, nonce, policy version, immutable payout, and produces real unsigned Cardano CBOR via `@meshsdk/core-cst` (`Serialization.Transaction`) when verified deployment + UTxOs are present. | **VERIFIED (unit + CBOR round-trip)** |
| **GATE 3 · M02-D Escrow Lifecycle (3 actions)** | Implemented `SubmitRebalance`, `SettleRebalance`, and `CancelRebalance` preparation preserving Thread NFT, `EscrowDatum`, order marker, vault reference script input, oracle reference input, `min_out_atoms`, escrow `expires_at_ms` deadline, and gross budget counters. Explicitly labeled `YACI_TEST_ESCROW` (NEVER presented as live Minswap V2 integration). | **VERIFIED (unit + adversarial)** |
| **GATE 4 · Transaction Review UI & Fail-Closed Locks** | Built `TxReviewPanel` (`src/components/vault/tx-review-panel.tsx`) integrated into `/app/vaults/new`, `/app/vaults/[id]`, and `/app/vaults/[id]/policies`. Displays unsigned CBOR, inputs, outputs, reference inputs, estimated fee, collateral, immutable payout, script hash, Yaci test escrow disclaimer, and block reasons. Returns explicit `UNAVAILABLE` (`VAULT_DEPLOYMENT_UNAVAILABLE`) when deployment artifacts are absent without inventing hashes/CBOR. Signing & submission remain **unconditionally disabled** on Preprod & Mainnet. | **VERIFIED** |
| **GATE 5 · Verification** | Executed `npm ci`, `typecheck`, `lint`, `test` (**9/9 files, 45/45 tests**), and `build` (23 routes including dynamic `ƒ /api/transactions/prepare`). Live Yaci DevKit container was not running in this branch (M02-D contracts live on unmerged PR #9), so Yaci on-chain submission is reported as **BLOCKED / UNVERIFIED** on this branch (verified via `@meshsdk/core-cst` CBOR round-trip tests instead). | **VERIFIED (CLI + unit/adversarial)** / **BLOCKED (live Yaci on unmerged PR #9)** |

## Verification Commands & Results

All commands executed cleanly inside `apps/web/`:

| Command | Exit Code | Result |
|---|---:|---|
| `npm ci` | `0` | Clean deterministic install (623 packages, 0 vulnerabilities) |
| `npm run typecheck` | `0` | `tsc --noEmit` — 0 errors |
| `npm run lint` | `0` | `eslint` — 0 errors, 0 warnings |
| `npm run test` | `0` | **9/9 test files, 45/45 tests passed** (including 8 new M05-C tests in `vault-transactions.test.ts` covering all 11 actions, PR #9 order marker vector, `EscrowDatum`, SettleRebalance deadline/slippage guards, CancelRebalance owner/post-deadline authority, `UNAVAILABLE` without fabricated hashes, and Preprod/Mainnet signing locks) |
| `npm run build` | `0` | Next.js 16.5.1 production build — 23 routes compiled, all 7 `/api/*` routes dynamic (`ƒ`) |

## Pending Blockers (External to M05-C)

1. **Unmerged M02-D Contracts & Blueprint:** PR #9 (`feat/m02d-escrow-lifecycle`) is open; `blueprint/plutus.json` is not present on this frontend branch, so live Yaci E2E transaction submission from `apps/web` requires merging M02-D and building the CIP-57 blueprint (`just build`) + running `just -f devnet/Justfile dev`.
2. **Real DEX Integration (Minswap V2):** M02-D uses `test_escrow.test_escrow.mint` (Yaci test escrow). Real DEX integration remains **NO-GO**.
3. **Preprod & Mainnet Execution:** Both remain **NO-GO** (`VAULT_DEPLOYMENT_UNAVAILABLE`; signing and submission unconditionally disabled).
4. **M04 Quant Engine Service:** Not yet deployed (`QUANT_API_UNAVAILABLE`).
