# M11-G.2 · Market Registry & Integration Readiness

Offline, fail-closed Typed Market Registry and Vault ABI v3 integration readiness evaluator implemented in [m11_market_readiness.py](../scripts/m11_market_readiness.py) with regression tests in [test_m11_g2_readiness.py](../scripts/test_m11_g2_readiness.py).

## 1. Typed Market Registry (Gate 1)

`build_market_registry()` normalizes [m11_preprod_discovery.py](../scripts/m11_preprod_discovery.py) (`M11-G.1B`) reports into typed `MarketRegistryEntry` records containing:

- **Provenance & Strict Separation**: `provenance` (`REAL_PREPROD_DISCOVERY` | `SYNTHETIC_FIXTURE`), `is_synthetic`, and `execution_authorized: false` (discovery never authorizes execution).
- **Network & Asset Identities**: `network` (`preprod`), `network_magic` (`1`), `offer_asset`, `ask_asset`.
- **DEX & Pool Identity**: `dex_protocol` (`minswap-v2`), `datum_version` (`PoolV2.Datum`), `pool_identity` (`pool_ref`, `address`, decoded Bech32 `script_hash` == `d6ba9b7509eac866288ff5072d2a18205ac56f744bc82dcd808cb8fe`, `auth_token_unit` == official `MSP`, `auth_token_qty == 1`).
- **Observed Reserves & Fees**: `reserve_a`, `reserve_b`, `utxo_reserve_a`, `utxo_reserve_b`, `total_liquidity`, `fee_a`, `fee_b`, `dynamic_fee_enabled`.
- **Oracle Identity & Freshness**: `source`, `label`, `unit`, `address`, `provenance_kind`, `price_raw`, `created_ms`, `expiry_ms`, `tip_time_s`, `pool_block_time_s`, `pool_age_s`, `oracle_age_ms`, `max_oracle_age_ms`, `is_fresh`.
- **Evidence Hash**: Deterministic SHA-256 over canonical JSON (`evidence_hash`).

### Registry States

| State | Meaning | Execution Authorized |
| --- | --- | --- |
| `DISCOVERED` | Candidate pool discovered with valid structure, pending full verification | `false` |
| `VERIFIED` | Real Preprod pool + fresh authenticated oracle verified with complete evidence | `false` |
| `UNSUPPORTED` | Valid evidence, but protocol/datum/order-model is incompatible (e.g. dynamic fee or Vault ABI v3 vs Minswap V2 async batcher model) | `false` |
| `BLOCKED` | Fail-closed on missing/incomplete evidence, zero liquidity, stale/expired oracle, wrong identity, truncation, or rejected synthetic fixture | `false` |

## 2. Vault ABI v3 vs Minswap V2 Compatibility Matrix (Gate 2)

| Component | Vault ABI v3 (`escrow.ak` / `model.ak`) | Minswap V2 (`PoolV2` / `OrderV2`) | Readiness Status |
| --- | --- | --- | --- |
| **Batcher Fee** | `batcher_fee_lovelace == 0` enforced in `escrow.ak` | Requires non-zero batcher fee (`> 0` lovelace) for off-chain batchers | `BLOCKED` |
| **Escrow & Order Model** | `EscrowDatum` + `MANDATE_ORDER_V1` marker + `safe_outputs` restricted to vault/escrow/VK inputs | Order UTxO locked at Minswap V2 Order script with `OrderV2` datum | `UNSUPPORTED` |
| **Settlement** | Atomic `SettleRebalance` verifying `ask >= min_out_atoms`, deposit return, `nonce + 1` | Asynchronous two-step batcher execution returning swapped assets to receiver | `BLOCKED` |
| **Recovery** | Deterministic `CancelRebalance` after `expires_at_ms` | Requires spending `OrderV2` UTxO with Minswap `CancelOrder` redeemer | `BLOCKED` |
| **Oracle Feed** | `MANDATE_ORACLE_V1` NFT with `FeedDatum` (`numerator/denominator <= 10^18`, `observed_at_ms`, `sequence`) | Charli3 Preprod `GenericData` `PriceData` map (`0/1/2`); Orcfax undeployed on Preprod | `BLOCKED` |
| **Quant Engine** | Strictly advisory-only (`advisoryOnly: true`, `vaultAbiVersion: 3`) | Cannot override on-chain constraints or authorize execution | `ADVISORY_ONLY` |

## 3. Reproducible Commands (Offline)

Run unit tests (existing M11-G.1B + new M11-G.2 regression suite):

```bash
python3 -B -m unittest scripts/test_m11_discovery.py scripts/test_m11_g1b_discovery.py scripts/test_m11_g2_readiness.py -v
```

Syntax and CLI checks:

```bash
python3 -B -m py_compile scripts/m11_market_readiness.py scripts/test_m11_g2_readiness.py
python3 -B scripts/m11_market_readiness.py --help
```

Evaluate a real M11-G.1B Preprod discovery report produced in WSL2:

```bash
python3 -B scripts/m11_market_readiness.py --report "$out/m11g1b-report.json" --out "$out/m11g2-readiness.json"
```
