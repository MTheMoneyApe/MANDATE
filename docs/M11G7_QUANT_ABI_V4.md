# MISSION M11-G.7 — Quant Engine Vault ABI v4 Alignment & Historical Data Pipeline

- **Branch**: `feat/m11g7-quant-abi-v4-real-data`
- **Base PR Target**: `feat/m11g6-frontend-abi-v4-ux`
- **Scope**: `services/quant-engine/**` and `docs/M11G7_QUANT_ABI_V4.md` (advisory-only quant engine; no changes to `on-chain/`, `off-chain/`, `apps/web/`, `devnet/`, or `scripts/`).

---

## 1. Vault ABI v4 Alignment Summary

### Schema & Strict Integer Enforcement (`services/quant-engine/quant_engine/models.py`)
- Enforced `pydantic.StrictInt` across all integer monetary/bounds/timestamp/version types (`Safe`, `Atoms`, `SignedAtoms`, `Ratio`, `Bps`, `output_index`, `offer_decimals`, `ask_decimals`, `max_trade_bps`, `interval_ms`, `lookbackDays`).
- Extended `Limits` (aliased as `VaultPolicy = Limits`) with `max_batcher_fee_lovelace: Atoms = 0` (backward-compatible default `0` for v3 fixtures).
- Extended `Snapshot` with:
  - `abi_version: Literal[3, 4]`
  - `batcher_fee_lovelace: SignedAtoms = 0` (accepts signed integers so negative values can be explicitly rejected as `BATCHER_FEE_EXCEEDED` by the engine rather than silently coerced).
- Added strict validation schemas for real historical datasets: `DateRange`, `HistoricalObservation`, and `HistoricalDataset` (`synthetic: StrictBool`).

### Proposal Engine & Exact Integer Formulas (`services/quant-engine/quant_engine/engine.py`)
- **Advisory-only invariant**: `advisoryOnly: True` preserved on all responses and `/health`.
- **ABI version advertising**:
  - `GET /health` (`quant_engine/main.py`) returns `vaultAbiVersion: 4`.
  - `proposal()` / `evaluate_proposal()` returns `vaultAbiVersion = snapshot.abi_version` when a snapshot is provided, or `4 if request.policyVersion >= 4 else 3` otherwise (supporting `policyVersion >= 4` while preserving v3 fixture compatibility).
- **Batcher fee rejection gate**:
  - Rejects with `decision: "HOLD"` and `holdReason: "BATCHER_FEE_EXCEEDED"` whenever:
    ```text
    batcher_fee_lovelace < 0  OR  batcher_fee_lovelace > limits.max_batcher_fee_lovelace
    ```
- **Exact integer reserve & fee accounting**:
  - Minimum vault ADA balance check:
    ```text
    ada_balance < limits.min_vault_lovelace + snapshot.batcher_fee_lovelace  =>  HOLD (POLICY_BOUND)
    ```
  - Available ADA reserve when offering ADA:
    ```text
    reserve = max(0, snapshot.offer_balance - limits.min_vault_lovelace - snapshot.batcher_fee_lovelace)
    ```
  - Total conservative fee (all exact integer / `Fraction` ceiling arithmetic):
    ```text
    fees = snapshot.fixed_fee_lovelace
         + snapshot.batcher_fee_lovelace
         + ceil(Fraction(debit * snapshot.variable_fee_bps, 10_000))
    ```
  - Output intent exposes `proposal_id`, `max_batcher_fee_lovelace`, and `batcher_fee_lovelace` alongside existing fields.

### Canonical `proposal_id` Formula (`compute_proposal_id`)
- Domain separator: `MANDATE_PROPOSAL_V4\0` (`b"MANDATE_PROPOSAL_V4\0"`).
- Canonical payload (serialized via `json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")`):
  - `abi_version`
  - `vault_id`, `vault_ref`, `thread_nft_unit`, `expected_nonce`, `policy_version`
  - `oracle_ref`, `oracle_sequence`, `offer`, `ask`
  - `offered_atoms`, `min_out_atoms` (decimal strings)
  - `order_expires_at_ms`, `expires_at_ms`
  - `max_batcher_fee_lovelace`, `batcher_fee_lovelace` (decimal strings)
  - `cost_lovelace`, `net_benefit_lovelace` (decimal strings)
- Digest:
  ```text
  proposal_id = sha256(b"MANDATE_PROPOSAL_V4\0" + canonical_json_bytes).hexdigest()
  ```
- Any modification to `policy_version`, `max_batcher_fee_lovelace`, `batcher_fee_lovelace`, or any bound intent/vault/oracle field deterministically changes `proposal_id`.

### Snapshot Cursor State & Historical Data Classification (`source.py`, `backtest.py`)
- `accept_snapshot()` excludes `batcher_fee_lovelace` (alongside `fixed_fee_lovelace` and `variable_fee_bps`) from immutable `vault_state` so dynamic DEX batcher fees do not falsely trigger UTxO state-mismatch holds.
- `classify_dataset()` and `load_historical_dataset()` strictly distinguish `REAL_HISTORICAL_DATA` (`synthetic: false` and no `SYNTHETIC` label) from `SYNTHETIC_FIXTURE_ONLY`, verifying `observation_count`, `lovelace_per_token` parity, strictly increasing timestamps, and `date_range` boundaries.
- `backtest.py` adds `run_walk_forward()` and runs walk-forward backtesting on `services/quant-engine/data/ada_usd_historical.json` for `ADA/USD` (`synthetic: false`, no silent fallback), while keeping `ADA/USDM` explicitly labeled `SYNTHETIC_FIXTURE_ONLY`.

---

## 2. Historical Dataset Status

- **STATUS**: `FETCHED`
- **Synthetic**: `false` (`REAL_HISTORICAL_DATA`)
- **Source**: `coingecko` (CoinGecko Public API fallback; Binance Public Klines returned an error/geo-block in this VM)
- **URL**: `https://api.coingecko.com/api/v3/coins/cardano/market_chart?vs_currency=usd&days=365&interval=daily`
- **Date range (UTC)**: `2025-12-15` to `2026-12-14`
- **Download timestamp (UTC)**: `2026-12-14T01:12:02Z`
- **Record count**: `365` daily observations
- **Data file**: `services/quant-engine/data/ada_usd_historical.json`
- **SHA-256**: `47aaa82d7f6882db79f6c0be0ebcde1edbde24702ea9f1fb1c14d5e9b0c5213c`
- **Metadata file**: `services/quant-engine/data/METADATA.md`
- **Fetcher script**: `services/quant-engine/scripts/fetch_ada_history.py` (Python stdlib only; no API keys)

### Reproducible Fetch Command
```bash
python3 services/quant-engine/scripts/fetch_ada_history.py
```

---

## 3. Verification Gates (Literal Outputs)

All verification commands were executed in `services/quant-engine/` (and repo root for the secret scan).

### `python3 --version`
```text
Python 3.12.16
```

### `python3 -m pip check`
```text
No broken requirements found.
```

### `python3 -m pytest -v`
```text
============================= test session starts ==============================
platform linux -- Python 3.12.16, pytest-9.2.0, pluggy-1.7.0 -- /opt/pyenv/versions/3.12.16/bin/python3
cachedir: .pytest_cache
rootdir: /home/antigravity/MTheMoneyApe/MANDATE/services/quant-engine
plugins: anyio-4.16.0
collecting ... collected 18 items

tests/test_engine.py::test_positive_clipping_and_abi PASSED              [  5%]
tests/test_engine.py::test_reprices_fixed_cost_after_clipping PASSED     [ 11%]
tests/test_engine.py::test_minimum_vector_and_rounding PASSED            [ 16%]
tests/test_engine.py::test_reverse_pair_quantities PASSED                [ 22%]
tests/test_engine.py::test_history_gate[0] PASSED                        [ 27%]
tests/test_engine.py::test_history_gate[29] PASSED                       [ 33%]
tests/test_engine.py::test_stale_mismatch_and_unavailable PASSED         [ 38%]
tests/test_engine.py::test_inconsistent_prices_and_outliers PASSED       [ 44%]
tests/test_engine.py::test_budget_cooldown_and_pending PASSED            [ 50%]
tests/test_engine.py::test_regularized_covariance_and_walk_forward PASSED [ 55%]
tests/test_engine.py::test_hmac_and_client_auth PASSED                   [ 61%]
tests/test_engine.py::test_cursors_can_advance_and_survive_reopening PASSED [ 66%]
tests/test_engine.py::test_authenticated_duplicate_keys_hold PASSED      [ 72%]
tests/test_m11g7_abi_v4.py::test_health_reports_vault_abi_v4 PASSED      [ 77%]
tests/test_m11g7_abi_v4.py::test_abi_v4_batcher_fee_validation_and_rejection PASSED [ 83%]
tests/test_m11g7_abi_v4.py::test_abi_v4_proposal_id_determinism_and_tamper_evidence PASSED [ 88%]
tests/test_m11g7_abi_v4.py::test_historical_dataset_loader_and_synthetic_classification PASSED [ 94%]
tests/test_m11g7_abi_v4.py::test_walk_forward_backtest_on_real_ada_usd_historical_data PASSED [100%]

=============================== warnings summary ===============================
../../../../../../opt/pyenv/versions/3.12.16/lib/python3.12/site-packages/fastapi/testclient.py:1
  /opt/pyenv/versions/3.12.16/lib/python3.12/site-packages/fastapi/testclient.py:1: StarletteDeprecationWarning: Using `httpx` with `starlette.testclient` is deprecated; install `httpx2` instead.
    from starlette.testclient import TestClient as TestClient  # noqa

-- Docs: https://docs.pytest.org/en/stable/how-to/capture-warnings.html
======================== 18 passed, 1 warning in 1.96s =========================
```

### `python3 -m compileall quant_engine`
```text
Listing 'quant_engine'...
Listing 'quant_engine/fixtures'...
```

### Secret Scan (Changed & New Files)
```text
Scanned 9 files: NO_SECRETS_FOUND
```
