import json
from fractions import Fraction
from math import floor
from pathlib import Path

import numpy as np

from .engine import BPS, MIN_OBSERVATIONS, anomalous, ceil_ratio, estimates, optimize
from .models import BacktestRequest
from .source import (
    HISTORICAL_DATA_PATH,
    REAL_HISTORICAL_DATA,
    SYNTHETIC_FIXTURE_ONLY,
    classify_dataset,
    load_historical_dataset,
)

SCALE = 1_000_000
FIXTURE = Path(__file__).parent / "fixtures" / "ada-usdm.json"


def run_walk_forward(
    prices: list[int],
    drift_threshold_bps: int,
    *,
    fee_bps: int = 30,
    fixed_fee: int = 200_000,
) -> dict:
    cash, tokens = 100_000_000, 0
    turnover_bps, trades, paid = 0, 0, 0
    for i in range(MIN_OBSERVATIONS - 1, len(prices) - 1):
        price = Fraction(prices[i], SCALE)
        token_value = floor(tokens * price)
        wealth = cash + token_value
        window = np.array([[1.0, p / SCALE] for p in prices[i-MIN_OBSERVATIONS+1:i+1]])
        if anomalous(window):
            continue
        model = estimates(window)
        current = np.array([cash / wealth, token_value / wealth])
        offer = 0 if model.mean[1] > model.mean[0] else 1
        fraction = optimize(model, offer, current, fee_bps)
        notional = floor(Fraction.from_float(fraction) * wealth)
        if notional * BPS <= drift_threshold_bps * wealth:
            continue
        if offer == 0:
            notional = min(notional, (cash - fixed_fee) * BPS // (BPS + fee_bps))
            delta = floor(Fraction(notional) / price)
            gross = ceil_ratio(delta * price)
        else:
            delta = min(tokens, floor(Fraction(notional) / price))
            gross = floor(delta * price)
        fee = fixed_fee + ceil_ratio(Fraction(gross * fee_bps, BPS))
        edge = floor(gross * Fraction.from_float(abs(float(model.mean[1] - model.mean[0]))))
        if gross <= 0 or edge <= fee or (offer == 0 and gross + fee > cash):
            continue
        cash += -gross - fee if offer == 0 else gross - fee
        tokens += delta if offer == 0 else -delta
        trades += 1
        paid += fee
        turnover_bps += gross * BPS // wealth

    final = cash + floor(Fraction(tokens * prices[-1], SCALE))
    return {
        "observationCount": len(prices),
        "rebalanceCount": trades,
        "estimatedTurnoverBps": turnover_bps,
        "endingLovelace": str(final),
        "feesLovelace": str(paid),
        "netPnlLovelace": str(final - 100_000_000),
    }


def backtest(request: BacktestRequest, historical_path: Path | None = None) -> dict | None:
    if request.pair == "ADA/USD":
        target = historical_path or HISTORICAL_DATA_PATH
        if not target.exists():
            return None
        dataset = load_historical_dataset(target, require_real=True)
        prices = dataset.lovelace_per_token[-request.lookbackDays:]
        metrics = run_walk_forward(prices, request.driftThresholdBps)
        return {
            "abiVersion": "m04-v1",
            "advisoryOnly": True,
            "fixture": dataset.label,
            "dataSourceKind": REAL_HISTORICAL_DATA,
            "synthetic": False,
            "source": dataset.source,
            "dateRange": dataset.date_range.model_dump(),
            "holdReason": "INSUFFICIENT_HISTORY" if len(prices) < MIN_OBSERVATIONS else None,
            "metrics": metrics,
        }

    if request.pair != "ADA/USDM":
        return None
    data = json.loads(FIXTURE.read_text())
    prices = data["lovelace_per_token"][-request.lookbackDays:]
    metrics = run_walk_forward(prices, request.driftThresholdBps)
    return {
        "abiVersion": "m04-v1",
        "advisoryOnly": True,
        "fixture": data["label"],
        "dataSourceKind": classify_dataset(data),
        "synthetic": classify_dataset(data) == SYNTHETIC_FIXTURE_ONLY,
        "holdReason": "INSUFFICIENT_HISTORY" if len(prices) < MIN_OBSERVATIONS else None,
        "metrics": metrics,
    }
