import hmac
import os
import time
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException

from .backtest import backtest
from .engine import proposal
from .models import BacktestRequest, ProposalRequest
from .source import accept_snapshot, load_snapshot


def authenticate(x_api_key: str = Header(default="")):
    secret = os.environ.get("MANDATE_QUANT_API_KEY", "")
    if secret and not hmac.compare_digest(x_api_key.encode(), secret.encode()):
        raise HTTPException(401, "Invalid API credentials")


app = FastAPI(title="MANDATE Quant Engine", docs_url=None, redoc_url=None)


def now_ms() -> int:
    return time.time_ns() // 1_000_000


@app.get("/health")
def health():
    return {"abiVersion": "m04-v1", "vaultAbiVersion": 3, "service": "mandate-quant",
            "timestampMs": now_ms(), "advisoryOnly": True}


@app.post("/v1/proposals", dependencies=[Depends(authenticate)])
def proposals(request: ProposalRequest):
    location = os.environ.get("MANDATE_QUANT_SNAPSHOT_FILE")
    raw_key = os.environ.get("MANDATE_QUANT_SNAPSHOT_HMAC_HEX", "")
    try:
        key = bytes.fromhex(raw_key)
    except ValueError:
        key = b""
    snapshot = load_snapshot(Path(location) if location else None, key if len(key) == 32 else None)
    now = now_ms()
    result = proposal(request, snapshot, now)
    if snapshot is None or result.get("holdReason") in {
        "VAULT_BINDING_MISMATCH", "STALE_OR_FUTURE_DATA", "INCONSISTENT_DATA",
    }:
        return result

    state = os.environ.get("MANDATE_QUANT_SNAPSHOT_STATE_DB")
    if not state or not accept_snapshot(
        snapshot,
        Path(state),
        os.environ.get("MANDATE_QUANT_SNAPSHOT_NETWORK", ""),
        os.environ.get("MANDATE_QUANT_ORACLE_POLICY", ""),
        os.environ.get("MANDATE_QUANT_ORACLE_UPDATER", ""),
    ):
        return proposal(request, None, now)
    return result


@app.post("/v1/backtest", dependencies=[Depends(authenticate)])
def backtests(request: BacktestRequest):
    result = backtest(request)
    if result is None:
        raise HTTPException(404, "No labeled backtest fixture for this pair")
    return result
