# MISSION M11-G.6 — Frontend ABI v4 Alignment, Market Readiness & Adversarial Demo Mode

- **Branch:** `feat/m11g6-frontend-abi-v4-ux`
- **Base Branch:** `feat/m11g5-offchain-abi-v4-builders` (`37d8c0295aa49e4a1af982567c52178fb4108477`, PR #26)
- **File Ownership:** Exclusively `apps/web/` and `docs/M11G6_FRONTEND_ABI_V4.md`

## Summary of Changes

1. **ABI v4 Domain & `tx-gate.ts` (`apps/web/src/lib/types/m01.ts`, `apps/web/src/lib/domain/tx-gate.ts`, `apps/web/src/lib/domain/vault-validator.ts`, `apps/web/src/lib/transactions/types.ts`, `apps/web/src/app/api/cardano/vaults/route.ts`):**
   - Bumped `EXPECTED_VAULT_ABI_VERSION` to `4` (preserving `LEGACY_VAULT_ABI_V3_VERSION = 3` for PR #8 historical hash vector tests).
   - Added ABI v4 types: `OrderCanceller` (`CancellerOwner | CancellerAdapter | CancellerAgent | CancellerOther`), `MarketState` (`DISCOVERED | VERIFIED | UNSUPPORTED | BLOCKED`), `DataProvenance` (`REAL_PREPROD_DISCOVERY | SYNTHETIC_FIXTURE`), `MarketReadinessSnapshot`, `VaultPolicy.order_script`, and `PendingOrder.canceller`.
   - Enforced fail-closed ABI v4 gates in `evaluateTxCapabilities()`:
     - `BATCHER_FEE_EXCEEDED`: rejects `batcher_fee_lovelace <= 0n`, `> policy.max_batcher_fee_lovelace`, or `> Settings.global_max_batcher_fee_lovelace`.
     - `INVALID_ORDER_CANCELLER`: rejects `CancellerAgent`, `CancellerOther`, or `agent_pkh` spoofing `owner_pkh`.
     - `MARKET_BLOCKED`: rejects `SubmitRebalance` when `marketState` is `BLOCKED` or `UNSUPPORTED`.
     - `DAILY_BUDGET_EXCEEDED`: rejects `lovelace_used + offered_atoms > max_daily_lovelace`.
     - `PROTOCOL_PAUSED`: blocks `SubmitRebalance` when `SettingsDatum.current.pause_protocol` is `true` (never blocking `SettleRebalance` or `CancelRebalance`).
     - Preserves `MAINNET_BLOCKED`, `NONCE_MISMATCH`, `PROPOSAL_EXPIRED`, `SLIPPAGE_THRESHOLD_BREACH`, and unconditional `canSign: false` / `canSubmit: false`.

2. **Market Readiness & Provenance Panel (`apps/web/src/components/vault/market-readiness-panel.tsx`, mounted on `/app`):**
   - Displays explicit market state (`DISCOVERED`, `VERIFIED`, `UNSUPPORTED`, `BLOCKED`), data provenance (`REAL_PREPROD_DISCOVERY` vs `SYNTHETIC_FIXTURE`), `Execution Authorized: False`, `CPMM Simulator / Yaci DevKit` label, and `MAINNET DISABLED`.

3. **Asynchronous Cycle & Policy Editor (`apps/web/src/components/vault/policy-editor.tsx`, `apps/web/src/components/vault/security-controls.tsx`):**
   - Added `max_batcher_fee_lovelace` and `OrderCanceller` selector (`MinswapV2Adapter (after deadline)` or `Owner (owner_pkh anytime)`, never `agent_pkh`) to `PolicyEditor` with ABI v4 preview output.
   - Added **Settle Rebalance** and **Cancel Rebalance** unsigned ABI v4 preview buttons to `PendingRebalance` vaults in `SecurityControls`, showing Thread NFT retention in `VaultValidator` and warning that `RevokeAgent` does not automatically recover funds committed to pending external orders.

4. **Adversarial Demo Mode (`apps/web/src/components/vault/adversarial-demo-panel.tsx`):**
   - Interactive compromised-agent simulator testing 3 live `tx-gate.ts` attack vectors:
     - **(a) M01 Slippage Breach:** `120 tADA` @ `0.652`, 1% max → `77,220,000` rejected against `77,457,600` floor (`CODE: SLIPPAGE_THRESHOLD_BREACH`).
     - **(b) Batcher Fee & Daily Budget:** `5 ADA` fee (`> 2 ADA` policy cap) and daily budget overflow (`CODE: BATCHER_FEE_EXCEEDED`, `CODE: DAILY_BUDGET_EXCEEDED`).
     - **(c) Agent Canceller Hijack:** `agent_pkh` as `OrderCanceller` (`CODE: INVALID_ORDER_CANCELLER`).
   - Explicitly notes that final enforcement authority is the on-chain Aiken Plutus V3 smart contract.

## Literal Verification Gate Outputs

### `npm test` (`apps/web/`)
```text
 Test Files  12 passed (12)
      Tests  69 passed (69)
```

### `npx tsc --noEmit` (`apps/web/`)
```text
npm notice run @mandate/web@0.1.0 npx
npm notice run 'tsc' --noEmit
```
Exit code: `0`

### `npm run build` (`apps/web/`)
```text
▲ Next.js 16.5.1 (Turbopack)
✓ Compiled successfully in 19.8s
  Running TypeScript ...
  Finished TypeScript in 10.9s ...
✓ Generating static pages using 1 worker (23/23) in 1647ms
```
Exit code: `0`

### Secret Scan
```text
NO_SECRETS_FOUND
```
