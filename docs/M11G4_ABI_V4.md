# M11-G.4 · Vault ABI v4: Minswap V2 Settlement Adapter & Oracle FeedDatum

On-chain implementation of **Vault ABI v4** (`VaultDatum.version == 4`), replacing the v3 `test_escrow` marker model with a dedicated `MinswapV2Adapter` settlement validator, bounded batcher fees enforced against `VaultPolicy` and `contracts-library` `Settings`, and `Settings`-authenticated `MANDATE_ORACLE_V1` `FeedDatum` price validation.

## 1. ABI v4 Changes

### P0.1 Bounded Batcher Fee & `Settings` (`on-chain/lib/vault/settings.ak`, `execution.ak`, `escrow.ak`)
- Added [`VaultSettings`](file:///home/antigravity/MTheMoneyApe/MANDATE/on-chain/lib/vault/settings.ak) decoded from `contracts_library/settings/types.SettingsDatum.current`:
  - `pause_protocol: Bool`
  - `global_max_batcher_fee_lovelace: Int`
  - `authorized_oracles: List<OracleRegistryEntry>`
- Parameterized [`vault`](file:///home/antigravity/MTheMoneyApe/MANDATE/on-chain/validators/vault.ak) on `(seed: OutputReference, settings_policy: PolicyId, settings_token_name: AssetName)` so `Settings` NFT identity is compile/deploy-time bound.
- `SubmitRebalance` requires:
  - `!settings.pause_protocol`
  - `order.batcher_fee_lovelace > 0`
  - `order.batcher_fee_lovelace <= current.policy.max_batcher_fee_lovelace`
  - `order.batcher_fee_lovelace <= settings.global_max_batcher_fee_lovelace`
  - `VaultUTxO` continuation deducts `offered_atoms` of `offer` **plus** `batcher_fee_lovelace + order_deposit_lovelace` lovelace while preserving `lovelace >= policy.min_vault_lovelace`.
- `SettleRebalance` and `CancelRebalance` do **not** read `pause_protocol`, ensuring exit and recovery paths are never bricked.

### P0.2 Dedicated Settlement Adapter (`on-chain/validators/minswap_v2_adapter.ak`, `model.ak`, `escrow.ak`, `vault.ak`)
- Bumped `VaultDatum.version == 4`.
- Updated [`VaultPolicy`](file:///home/antigravity/MTheMoneyApe/MANDATE/on-chain/lib/vault/model.ak) to replace `order_marker_policy` with `order_script: ScriptHash` (`order_script != vault_policy`, `adapter_script != vault_policy`, `order_script != adapter_script`).
- Updated [`PendingOrder`](file:///home/antigravity/MTheMoneyApe/MANDATE/on-chain/lib/vault/model.ak) (`order_id`, `asset_in`, `amount_in`, `expected_min_out`, `deadline`, `nonce`, `oracle_sequence`, `batcher_fee_lovelace`, `order_deposit_lovelace`) and added `OrderCanceller` + `MinswapOrderDatum`.
- `SubmitRebalance`:
  - `VaultUTxO` retains the Thread NFT `(vault_policy, thread_name, 1)` and transitions to `PendingRebalance(order)` with `nonce + 1` and `tx.mint == assets.zero`.
  - Creates a single `OrderUTxO` at `address.from_script(order_script)` holding `batcher_fee_lovelace + order_deposit_lovelace` lovelace + `amount_in` of `offer`.
  - Enforces `success_receiver == adapter_addr` and `refund_receiver == adapter_addr` (`address.from_script(adapter_script)`).
  - Enforces `canceller` is `CancellerOwner(owner_pkh)` or `CancellerAdapter(adapter_script)` (never `agent_pkh`).
  - Enforces `expected_min_out >= oracle.ceil_quote(amount_in, price, policy.max_slippage_bps)`.
- Added [`minswap_v2_adapter`](file:///home/antigravity/MTheMoneyApe/MANDATE/on-chain/validators/minswap_v2_adapter.ak) (`AdapterAction`: `SettleOrder | CancelOrder`):
  - Bound to `(vault_policy, thread_name)`.
  - Verifies the unique `VaultUTxO` input is spent with `SettleRebalance` (for `SettleOrder`) or `CancelRebalance` (for `CancelOrder`).
  - Verifies zero outputs remain at the adapter script address.
- `SettleRebalance` (`escrow.resolve(..., cancel = False)`):
  - Spends `VaultUTxO` + `MinswapV2Adapter` UTxO(s), transitions to `Idle` (`nonce + 1`), requires `end <= order.deadline` and `received >= order.expected_min_out` of `ask` + `order_deposit_lovelace` returned to `VaultUTxO`.
- `CancelRebalance` (`escrow.resolve(..., cancel = True)`):
  - Spends `VaultUTxO` + (`MinswapV2Adapter` UTxO(s) or `OrderUTxO`), transitions to `Idle` (`nonce + 1`).
  - Authorized by `owner_pkh` signature anytime, or by any keeper when `start >= order.deadline` (even with `agent == None`).
  - Returns exact `order.amount_in` of `order.asset_in` + `order.order_deposit_lovelace` to `VaultUTxO`.
- Removed obsolete `on-chain/validators/test_escrow.ak`.

### P0.3 Oracle `FeedDatum` Adapter (`on-chain/lib/vault/oracle.ak`)
- `oracle.fresh_price` authenticates `OracleRegistryEntry { policy, name, script, updater }` against `settings.authorized_oracles`.
- Verifies `MANDATE_ORACLE_V1` NFT (`qty == 1`, `feed_value`), script address, `feed.updater == publisher`, exact pair & decimals, rational orientation (`numerator > 0`, `denominator > 0`, `<= 10^18`, `gcd == 1`), integer/rational-only `ceil_quote` & `offer_capital_lovelace`, and freshness (`observed_at_ms <= start && end - 1 - observed_at_ms <= policy.max_oracle_age_ms`).

## 2. Verification Results (Literal)

Command run in `on-chain/`:
```bash
export PATH="$HOME/.aiken/bin:$PATH" && aiken check && aiken build
```

Literal `aiken check` summary:
```text
      Summary 149 checks, 0 errors, 0 warnings
```

Literal `aiken build` output:
```text
    Compiling mandate/on-chain 0.0.0 (.)
    Compiling aiken-lang/stdlib v4.0.0 (./build/packages/aiken-lang-stdlib)
    Compiling input-output-hk/contracts-library-aiken v0.1.0 (./build/packages/input-output-hk-contracts-library-aiken)
   Generating project's blueprint (./plutus.json)
      Summary 0 errors, 0 warnings
```

### ExUnits Summary (from `aiken check` JSON output)

Preprod per-tx limits: `mem <= 14,000,000`, `cpu <= 10,000,000,000`.

| Test | `mem` | `cpu` | Status |
| --- | ---: | ---: | --- |
| `escrow_valid_submit_at_exact_minimum_then_settle` (Submit + Settle + Adapter) | `5,275,120` | `1,932,297,451` | pass |
| `submit_accepts_canceller_adapter` | `3,410,692` | `1,238,862,315` | pass |
| `cancel_rebalance_keeper_after_deadline_even_when_agent_none` | `2,077,214` | `745,022,343` | pass |
| `cancel_rebalance_owner_before_deadline` | `2,087,915` | `746,469,981` | pass |
| `adapter_cancel_happy_path_with_vault` | `2,179,441` | `787,163,143` | pass |
| Max across all 149 checks (`escrow_valid_submit_at_exact_minimum_then_settle`) | `5,275,120` | `1,932,297,451` | pass |
