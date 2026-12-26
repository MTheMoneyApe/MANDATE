# ADA/USD Historical Market Data

- **STATUS**: `FETCHED`
- **Synthetic**: `false`
- **Source**: `coingecko` (CoinGecko Public API)
- **URL**: `https://api.coingecko.com/api/v3/coins/cardano/market_chart?vs_currency=usd&days=365&interval=daily`
- **Date range (UTC)**: `2025-12-15` to `2026-12-14`
- **Download timestamp (UTC)**: `2026-12-14T01:12:02Z`
- **Record count**: `365` daily observations
- **Data file**: `services/quant-engine/data/ada_usd_historical.json`
- **SHA-256**: `47aaa82d7f6882db79f6c0be0ebcde1edbde24702ea9f1fb1c14d5e9b0c5213c`

## Schema

Top-level fields in `ada_usd_historical.json`:
- `label`, `pair`, `cadence`, `unit`
- `source`, `url`, `fetched_at_utc`, `synthetic` (`false`)
- `date_range`: `{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}`
- `observation_count`: integer (`180..365`)
- `lovelace_per_token`: `list[int]` (direct drop-in array for `quant_engine/backtest.py`, where each entry is `round(1_000_000 / close_usd)`)
- `observations`: `list[object]` with `date`, `timestamp_ms`, `open_usd`, `high_usd`, `low_usd`, `close_usd`, `volume_ada`, `volume_usd`, `lovelace_per_token`

## Reproduce

```bash
python3 services/quant-engine/scripts/fetch_ada_history.py
```
