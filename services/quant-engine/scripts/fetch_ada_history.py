#!/usr/bin/env python3
"""Fetch real daily historical ADA/USD market data for the quant-engine backtester.

Uses only Python standard library modules and requires no API keys.
Primary source: Binance Public Klines (ADAUSDT, 1d).
Fallback source: CoinGecko Public Market Chart (cardano, usd, daily).

Outputs:
  - services/quant-engine/data/ada_usd_historical.json (ONLY when real data is fetched)
  - services/quant-engine/data/METADATA.md (STATUS: FETCHED or STATUS: PENDING_FETCH)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
SERVICE_DIR = SCRIPT_DIR.parent
DATA_DIR = SERVICE_DIR / "data"
OUTPUT_JSON = DATA_DIR / "ada_usd_historical.json"
METADATA_MD = DATA_DIR / "METADATA.md"

SCALE = 1_000_000
MIN_OBSERVATIONS = 180
MAX_OBSERVATIONS = 365
DEFAULT_DAYS = 365
REQUEST_TIMEOUT_SEC = 15
USER_AGENT = "mandate-quant-engine/1.0 (+https://github.com/MTheMoneyApe/MANDATE)"

BINANCE_URL_TEMPLATE = (
    "https://api.binance.com/api/v3/klines?symbol=ADAUSDT&interval=1d&limit={days}"
)
COINGECKO_URL_TEMPLATE = (
    "https://api.coingecko.com/api/v3/coins/cardano/market_chart"
    "?vs_currency=usd&days={days}&interval=daily"
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ms_to_utc_date(timestamp_ms: int) -> str:
    return datetime.fromtimestamp(timestamp_ms / 1000.0, tz=timezone.utc).strftime(
        "%Y-%m-%d"
    )


def lovelace_per_usd(close_usd: float) -> int:
    if close_usd <= 0:
        raise ValueError(f"Non-positive ADA/USD price: {close_usd}")
    return int(round(SCALE / close_usd))


def http_get_json(url: str, timeout: int = REQUEST_TIMEOUT_SEC) -> Any:
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = getattr(resp, "status", 200)
        if status != 200:
            raise urllib.error.HTTPError(
                url, status, f"Unexpected HTTP status {status}", resp.headers, None
            )
        raw = resp.read().decode("utf-8")
    return json.loads(raw)


def fetch_binance(days: int) -> tuple[str, str, list[dict[str, Any]]]:
    url = BINANCE_URL_TEMPLATE.format(days=days)
    payload = http_get_json(url)
    if not isinstance(payload, list):
        raise ValueError(f"Expected JSON list from Binance, got {type(payload).__name__}")

    observations: list[dict[str, Any]] = []
    for row in payload:
        if not isinstance(row, list) or len(row) < 8:
            raise ValueError("Malformed Binance kline entry")
        ts_ms = int(row[0])
        open_usd = float(row[1])
        high_usd = float(row[2])
        low_usd = float(row[3])
        close_usd = float(row[4])
        volume_ada = float(row[5])
        volume_usd = float(row[7])
        observations.append(
            {
                "date": ms_to_utc_date(ts_ms),
                "timestamp_ms": ts_ms,
                "open_usd": open_usd,
                "high_usd": high_usd,
                "low_usd": low_usd,
                "close_usd": close_usd,
                "volume_ada": volume_ada,
                "volume_usd": volume_usd,
                "lovelace_per_token": lovelace_per_usd(close_usd),
            }
        )
    return "binance", url, observations


def fetch_coingecko(days: int) -> tuple[str, str, list[dict[str, Any]]]:
    url = COINGECKO_URL_TEMPLATE.format(days=days)
    payload = http_get_json(url)
    if not isinstance(payload, dict) or not isinstance(payload.get("prices"), list):
        raise ValueError("Malformed CoinGecko market_chart response")

    volumes_by_ts: dict[int, float] = {}
    for entry in payload.get("total_volumes", []):
        if isinstance(entry, list) and len(entry) >= 2:
            volumes_by_ts[int(entry[0])] = float(entry[1])

    by_date: dict[str, dict[str, Any]] = {}
    for entry in payload["prices"]:
        if not isinstance(entry, list) or len(entry) < 2:
            raise ValueError("Malformed CoinGecko price entry")
        ts_ms = int(entry[0])
        close_usd = float(entry[1])
        date_str = ms_to_utc_date(ts_ms)
        by_date[date_str] = {
            "date": date_str,
            "timestamp_ms": ts_ms,
            "open_usd": None,
            "high_usd": None,
            "low_usd": None,
            "close_usd": close_usd,
            "volume_ada": None,
            "volume_usd": volumes_by_ts.get(ts_ms),
            "lovelace_per_token": lovelace_per_usd(close_usd),
        }

    observations = [by_date[d] for d in sorted(by_date.keys())][-days:]
    return "coingecko", url, observations


def validate_observations(observations: list[dict[str, Any]]) -> None:
    count = len(observations)
    if count < MIN_OBSERVATIONS or count > MAX_OBSERVATIONS:
        raise ValueError(
            f"Expected {MIN_OBSERVATIONS}..{MAX_OBSERVATIONS} daily observations, got {count}"
        )
    prev_ts = -1
    for obs in observations:
        ts = obs["timestamp_ms"]
        if ts <= prev_ts:
            raise ValueError(
                f"Non-monotonic timestamps detected: {ts} <= {prev_ts}"
            )
        if obs["close_usd"] <= 0 or obs["lovelace_per_token"] <= 0:
            raise ValueError(f"Invalid price observation on {obs['date']}")
        prev_ts = ts


def write_fetched_outputs(
    source: str,
    url: str,
    fetched_at_utc: str,
    observations: list[dict[str, Any]],
) -> str:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    date_start = observations[0]["date"]
    date_end = observations[-1]["date"]
    label_source = "Binance Public Klines" if source == "binance" else "CoinGecko Public API"

    document = {
        "label": f"REAL HISTORICAL DATA · ADA/USD · {label_source}",
        "pair": "ADA/USD",
        "cadence": "daily",
        "unit": "lovelace per USD (six decimals, round(1_000_000 / close_usd))",
        "source": source,
        "url": url,
        "fetched_at_utc": fetched_at_utc,
        "synthetic": False,
        "date_range": {
            "start": date_start,
            "end": date_end,
        },
        "observation_count": len(observations),
        "lovelace_per_token": [obs["lovelace_per_token"] for obs in observations],
        "observations": observations,
    }

    serialized = json.dumps(document, indent=2) + "\n"
    raw_bytes = serialized.encode("utf-8")
    sha256_hex = hashlib.sha256(raw_bytes).hexdigest()

    tmp_path = OUTPUT_JSON.with_suffix(".json.tmp")
    tmp_path.write_bytes(raw_bytes)
    tmp_path.replace(OUTPUT_JSON)

    metadata = f"""# ADA/USD Historical Market Data

- **STATUS**: `FETCHED`
- **Synthetic**: `false`
- **Source**: `{source}` ({label_source})
- **URL**: `{url}`
- **Date range (UTC)**: `{date_start}` to `{date_end}`
- **Download timestamp (UTC)**: `{fetched_at_utc}`
- **Record count**: `{len(observations)}` daily observations
- **Data file**: `services/quant-engine/data/ada_usd_historical.json`
- **SHA-256**: `{sha256_hex}`

## Schema

Top-level fields in `ada_usd_historical.json`:
- `label`, `pair`, `cadence`, `unit`
- `source`, `url`, `fetched_at_utc`, `synthetic` (`false`)
- `date_range`: `{{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}}`
- `observation_count`: integer (`180..365`)
- `lovelace_per_token`: `list[int]` (direct drop-in array for `quant_engine/backtest.py`, where each entry is `round(1_000_000 / close_usd)`)
- `observations`: `list[object]` with `date`, `timestamp_ms`, `open_usd`, `high_usd`, `low_usd`, `close_usd`, `volume_ada`, `volume_usd`, `lovelace_per_token`

## Reproduce

```bash
python3 services/quant-engine/scripts/fetch_ada_history.py
```
"""
    METADATA_MD.write_text(metadata, encoding="utf-8")
    return sha256_hex


def write_pending_metadata(fetched_at_utc: str, errors: list[tuple[str, str, str]]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if OUTPUT_JSON.exists():
        OUTPUT_JSON.unlink()

    error_lines = "\n".join(
        f"- `{src}` (`{url}`): `{err}`" for src, url, err in errors
    )
    metadata = f"""# ADA/USD Historical Market Data

- **STATUS**: `PENDING_FETCH`
- **Synthetic**: `false` (no fabricated or placeholder dataset was written)
- **Last attempt (UTC)**: `{fetched_at_utc}`
- **Data file**: `services/quant-engine/data/ada_usd_historical.json` (not present until fetched on an internet-connected machine)

## Fetch Errors

Outbound network access to the public market-data endpoints failed in this environment:

{error_lines}

## Expected Schema (once fetched)

When `fetch_ada_history.py` succeeds, it writes `services/quant-engine/data/ada_usd_historical.json` with:
- `label`, `pair` (`"ADA/USD"`), `cadence` (`"daily"`), `unit`
- `source` (`"binance"` or `"coingecko"`), `url`, `fetched_at_utc`, `synthetic` (`false`)
- `date_range`: `{{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}}`
- `observation_count`: integer (`180..365`)
- `lovelace_per_token`: `list[int]` (`round(1_000_000 / close_usd)` for direct compatibility with `quant_engine/backtest.py`)
- `observations`: `list[object]` containing `date`, `timestamp_ms`, `open_usd`, `high_usd`, `low_usd`, `close_usd`, `volume_ada`, `volume_usd`, `lovelace_per_token`

## How to Fetch

Run from the repository root on an internet-connected machine (no API keys required):

```bash
python3 services/quant-engine/scripts/fetch_ada_history.py
```
"""
    METADATA_MD.write_text(metadata, encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch real daily historical ADA/USD data (Binance with CoinGecko fallback)."
    )
    parser.add_argument(
        "--days",
        type=int,
        default=DEFAULT_DAYS,
        help=f"Number of daily observations to fetch ({MIN_OBSERVATIONS}..{MAX_OBSERVATIONS}, default {DEFAULT_DAYS}).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not (MIN_OBSERVATIONS <= args.days <= MAX_OBSERVATIONS):
        print(
            f"ERROR: --days must be between {MIN_OBSERVATIONS} and {MAX_OBSERVATIONS}, got {args.days}",
            file=sys.stderr,
        )
        return 2

    attempt_ts = utc_now_iso()
    errors: list[tuple[str, str, str]] = []

    sources = [
        ("binance", BINANCE_URL_TEMPLATE.format(days=args.days), fetch_binance),
        ("coingecko", COINGECKO_URL_TEMPLATE.format(days=args.days), fetch_coingecko),
    ]

    for source_name, url, fetcher in sources:
        try:
            src, resolved_url, observations = fetcher(args.days)
            validate_observations(observations)
            sha256_hex = write_fetched_outputs(src, resolved_url, attempt_ts, observations)
            print(
                f"STATUS: FETCHED | source={src} | count={len(observations)} | "
                f"range={observations[0]['date']}..{observations[-1]['date']} | sha256={sha256_hex}"
            )
            return 0
        except Exception as exc:  # noqa: BLE001 - capture network/HTTP/JSON/validation errors cleanly
            errors.append((source_name, url, f"{type(exc).__name__}: {exc}"))

    write_pending_metadata(attempt_ts, errors)
    print("STATUS: PENDING_FETCH | All public market-data sources failed:", file=sys.stderr)
    for src, _url, err in errors:
        print(f"  - {src}: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
