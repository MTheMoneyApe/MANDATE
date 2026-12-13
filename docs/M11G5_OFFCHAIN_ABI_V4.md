# M11-G.5 · Off-Chain MeshJS Builders & Market Readiness Alignment (Vault ABI v4)

Off-chain MeshJS implementation and Market Readiness alignment for **Vault ABI v4** (`VaultDatum.version == 4n`), consuming the CIP-57 Plutus blueprint (`blueprint/plutus.json`) without cross-component source imports.

## 1. Off-Chain ABI v4 Builders (`off-chain/src/vault/`)

### `LiquidityAdapter` (`mode: "ASYNCHRONOUS"`) & `MinswapV2Adapter` (`off-chain/src/vault/minswap-adapter.ts`)
- Defines `LiquidityAdapter` with `readonly mode: "ASYNCHRONOUS"`, exposing `orderScript`, `orderAddress`, `buildOrderDatum`, `buildOrderValue`, `settleRedeemer`, and `cancelRedeemer`.
- Implements `MinswapV2Adapter` and `minswapV2AdapterDeployment(vaultPolicy, threadName, networkId)` deriving the parameterized `minswap_v2_adapter` Plutus V3 script from `bundledBlueprint`.
- Encodes ABI v4 types: `VaultSettings`, `OracleRegistryEntry`, `PendingOrder`, `OrderCanceller` (`owner` | `adapter` | `other`), and `MinswapOrderDatum`, with `validateOrderCanceller` rejecting `agent` or unauthorized cancellers.

### Vault ABI v4 Builders (`off-chain/src/vault/builders.ts`, `off-chain/src/vault/lifecycle.ts`)
- Bumped `VaultDatum` encoding to `version: 4n` and updated `VaultPolicy` to use `orderScript` instead of `orderMarkerPolicy`.
- Parameterized `vaultDeployment(seed, settings, networkId)` on `(seed, settings.policy, settings.name)` to match the compiled ABI v4 `vault` validator.
- Updated `buildSubmitRebalanceTx`, `buildSettleRebalanceTx`, and `buildCancelRebalanceTx` with:
  - Exact `bigint` arithmetic for offered amounts, `batcherFeeLovelace`, and `orderDepositLovelace`.
  - Pre-flight bounds checking for `batcherFeeLovelace` against both `VaultPolicy.maxBatcherFeeLovelace` and `VaultSettings.globalMaxBatcherFeeLovelace`.
  - `Settings` and `Oracle` UTxOs attached as reference inputs on `SubmitRebalance`.
  - Owner-anytime and keeper-after-deadline `CancelRebalance` paths and `MinswapV2Adapter` `SettleOrder` / `CancelOrder` spend redeemers.
- Updated `VaultLifecycleBuilders` in `off-chain/src/vault/lifecycle.ts` and supporting scripts (`off-chain/src/index.ts`, `off-chain/src/yaci-prepare.ts`, `off-chain/scripts/remote-preprod.ts`, `off-chain/scripts/historical-evidence.ts`) to ABI v4.

### `MANDATE_ORACLE_V1` `FeedDatum` Encoding (`off-chain/src/vault/oracle.ts`)
- Added `MAX_ORACLE_RATIONAL`, `bigintGcd`, `validateFeedObservation`, and exact `bigint` `ceilQuote`.
- Enforces reduced positive rational orientation (`numerator > 0n`, `denominator > 0n`, `<= 10^18`, `gcd == 1n`) in `oracleFeedData`.

### Blueprint Bundle (`blueprint/plutus.json`)
- Updated `blueprint/plutus.json` from the ABI v4 `on-chain` build and bundled 12 validators into `off-chain/src/blueprint.generated.ts` via `node scripts/bundle-blueprint.mjs`.

## 2. Market Readiness Alignment (`scripts/m11_market_readiness.py`, `scripts/test_m11_g2_readiness.py`)
- Updated `VAULT_ABI_VERSION = 4` and marked `batcher`, `escrow`, `settlement`, `recovery`, and `oracle` capabilities as `IMPLEMENTED` in ABI v4 compatibility evaluation.
- Preserved fail-closed `BLOCKED` verdicts whenever a real Preprod discovery report is missing, or pool/oracle data is stale, incomplete, wrong-identity, zero-liquidity, or synthetic (unless `--allow-synthetic` is explicitly passed for offline testing).
- Preserved `execution_authorized = False` and `quant_engine_advisory_only = True`.
- Updated `scripts/test_m11_g2_readiness.py` to cover all ABI v4 regression scenarios (valid pool + fresh oracle, zero-liquidity, stale oracle, wrong identity, incomplete evidence, incompatible dynamic-fee / wrong-ABI market, strict synthetic separation, missing discovery report, and CLI roundtrip).

## 3. Verification Gates (Literal Outputs)

### `npx tsc --noEmit` (in `off-chain/`)
```text
npm notice run mandate-off-chain@0.0.0 npx
npm notice run 'tsc' --noEmit
```
Exit code: `0`

### `npm test` (in `off-chain/`)
```text
npm notice run mandate-off-chain@0.0.0 pretest
npm notice run npm run bundle-blueprint
npm notice run mandate-off-chain@0.0.0 bundle-blueprint
npm notice run node scripts/bundle-blueprint.mjs
Bundled 12 validators from blueprint.
npm notice run mandate-off-chain@0.0.0 test
npm notice run vitest run --passWithNoTests

 RUN  v2.1.9 /home/antigravity/MTheMoneyApe/MANDATE/off-chain

 ↓ src/vault/builders.integration.test.ts (5 tests | 5 skipped)
 ✓ src/vault/abi.test.ts (9 tests) 3211ms
   ✓ Vault ABI v4 encoding & blueprint > derives parameterized vault and minswap_v2_adapter scripts from CIP-57 blueprint 301ms
   ✓ ABI v4 SubmitRebalance, SettleRebalance, CancelRebalance builders > constructs SubmitRebalance, SettleRebalance, and CancelRebalance (owner & keeper) without errors 2648ms
 ✓ src/remote-preprod.test.ts (7 tests) 11610ms
 ↓ src/contract.integration.test.ts (1 test | 1 skipped)
 ✓ src/vault/simulated-dex.test.ts (4 tests) 99ms
 ✓ src/contract.test.ts (3 tests) 196ms
 ✓ src/remote-diagnostics.test.ts (4 tests) 2264ms
 ✓ src/settings.test.ts (6 tests) 144ms
 ✓ src/remote-fees.test.ts (7 tests) 2170ms
 ✓ src/remote-window.test.ts (6 tests) 11ms

 Test Files  8 passed | 2 skipped (10)
      Tests  46 passed | 6 skipped (52)
   Start at  22:02:14
   Duration  38.67s (transform 1.41s, setup 0ms, collect 14.97s, tests 19.70s, environment 3ms, prepare 1.10s)
```
Exit code: `0`

### `python3 -B -m unittest scripts/test_m11_discovery.py scripts/test_m11_g1b_discovery.py scripts/test_m11_g2_readiness.py -v`
```text
test_complete_sample (scripts.test_m11_discovery.Discovery.test_complete_sample) ... ok
test_http_stops (scripts.test_m11_discovery.Discovery.test_http_stops) ... ok
test_network_and_freshness (scripts.test_m11_discovery.Discovery.test_network_and_freshness) ... ok
test_redaction (scripts.test_m11_discovery.Discovery.test_redaction) ... ok
test_transport (scripts.test_m11_discovery.Discovery.test_transport) ... ok
test_credential_protections (scripts.test_m11_g1b_discovery.TestM11G1BDiscovery.test_credential_protections) ... ok
test_oracle_freshness_and_rejection (scripts.test_m11_g1b_discovery.TestM11G1BDiscovery.test_oracle_freshness_and_rejection) ... ok
test_paginated_tusdm_over_100_and_pass_verdict (scripts.test_m11_g1b_discovery.TestM11G1BDiscovery.test_paginated_tusdm_over_100_and_pass_verdict) ... ok
test_pagination_truncation_blocks_discovery (scripts.test_m11_g1b_discovery.TestM11G1BDiscovery.test_pagination_truncation_blocks_discovery) ... ok
test_pool_validation_rejects_bad_msp_reserves_lp_fees_and_timestamp (scripts.test_m11_g1b_discovery.TestM11G1BDiscovery.test_pool_validation_rejects_bad_msp_reserves_lp_fees_and_timestamp) ... ok
test_1_valid_pool_and_fresh_oracle_verified_abi_v4_compatible_not_authorized (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_1_valid_pool_and_fresh_oracle_verified_abi_v4_compatible_not_authorized) ... ok
test_2_zero_liquidity_pool_blocked (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_2_zero_liquidity_pool_blocked) ... ok
test_3_stale_oracle_blocked (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_3_stale_oracle_blocked) ... ok
test_4_wrong_identity_blocked (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_4_wrong_identity_blocked) ... ok
test_5_incomplete_evidence_blocked (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_5_incomplete_evidence_blocked) ... ok
test_6_incompatible_market_dynamic_fee_and_wrong_abi_unsupported (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_6_incompatible_market_dynamic_fee_and_wrong_abi_unsupported) ... ok
test_7_synthetic_fixture_strict_separation (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_7_synthetic_fixture_strict_separation) ... ok
test_8_missing_discovery_report_fail_closed_blocked (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_8_missing_discovery_report_fail_closed_blocked) ... ok
test_discovered_state_and_cli_roundtrip (scripts.test_m11_g2_readiness.TestM11G2MarketReadiness.test_discovered_state_and_cli_roundtrip) ... ok

----------------------------------------------------------------------
Ran 19 tests in 0.162s

OK
```
Exit code: `0`

### Secret Scan
```text
NO_SECRETS_FOUND
```
