import json
from fractions import Fraction
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from quant_engine.backtest import backtest
from quant_engine.engine import compute_proposal_id, evaluate_proposal, proposal
from quant_engine.main import app
from quant_engine.models import BacktestRequest, ProposalRequest, Snapshot, VaultPolicy
from quant_engine.source import (
    HISTORICAL_DATA_PATH,
    REAL_HISTORICAL_DATA,
    SYNTHETIC_FIXTURE_ONLY,
    classify_dataset,
    load_historical_dataset,
)

NOW = 1_800_000_100_000
ADA = dict(policy="", name="")
TOKEN = dict(policy="cd" * 28, name="5553444d")


def v4_request(policy_version: int = 4) -> ProposalRequest:
    return ProposalRequest(
        vaultId="vault-v4",
        vaultRef={"transaction_id": "11" * 32, "output_index": 1},
        threadNftUnit="ab" * 60,
        expectedNonce=12,
        policyVersion=policy_version,
    )


def v4_snapshot(
    *,
    policy_version: int = 4,
    max_batcher_fee_lovelace: int = 2_000_000,
    batcher_fee_lovelace: int = 10_000,
    now: int = NOW,
    count: int = 40,
) -> Snapshot:
    series = [1_000_000 * 107**i // 100**i for i in range(count)]
    latest = series[-1]
    rate = Fraction(1_000_000, latest)
    req = v4_request(policy_version=policy_version)
    return Snapshot(
        abi_version=4,
        network="preprod",
        observed_at_ms=now,
        vault=req,
        state="Idle",
        agent_valid_until_ms=now + 120_000,
        budget_day=now // 86_400_000,
        trades_used=0,
        lovelace_used=0,
        last_execution_end_ms=None,
        offer_balance=100_000_000,
        ask_balance=3_000_000,
        limits=VaultPolicy(
            max_trade_lovelace=10_000_000,
            max_daily_lovelace=20_000_000,
            max_trade_bps=2000,
            max_slippage_bps=5,
            max_trades_per_day=3,
            min_vault_lovelace=2_000_000,
            max_oracle_age_ms=30_000,
            cooldown_ms=60_000,
            max_order_lifetime_ms=30_000,
            max_validity_ms=20_000,
            max_batcher_fee_lovelace=max_batcher_fee_lovelace,
        ),
        oracle=dict(
            ref={"transaction_id": "22" * 32, "output_index": 0},
            sequence=9,
            observed_at_ms=now,
            numerator=rate.numerator,
            denominator=rate.denominator,
            policy="33" * 28,
            script="33" * 28,
            name="4d414e444154455f4f5241434c455f5631",
            updater="44" * 28,
            offer=ADA,
            ask=TOKEN,
            offer_decimals=6,
            ask_decimals=6,
        ),
        interval_ms=1_000,
        history=[
            dict(
                timestamp_ms=now - (count - i - 1) * 1000,
                token_ada_numerator=n,
                token_ada_denominator=1_000_000,
            )
            for i, n in enumerate(series)
        ],
        fixed_fee_lovelace=1_000,
        variable_fee_bps=10,
        batcher_fee_lovelace=batcher_fee_lovelace,
    )


def test_health_reports_vault_abi_v4():
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["vaultAbiVersion"] == 4
    assert body["advisoryOnly"] is True


def test_abi_v4_batcher_fee_validation_and_rejection():
    req = v4_request(policy_version=4)

    # Valid ABI v4 batcher fee within policy cap
    ok = evaluate_proposal(req, v4_snapshot(max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=10_000), NOW)
    assert ok["decision"] == "PROPOSE"
    assert ok["vaultAbiVersion"] == 4
    assert ok["advisoryOnly"] is True
    assert ok["intent"]["batcher_fee_lovelace"] == "10000"
    assert ok["intent"]["max_batcher_fee_lovelace"] == "2000000"
    # 10_000_000 * 10 / 10_000 = 10_000 variable + 1_000 fixed + 10_000 batcher = 21_000
    assert int(ok["costLovelace"]) == 21_000

    # Exceeds max_batcher_fee_lovelace -> HOLD / BATCHER_FEE_EXCEEDED
    exceeded = evaluate_proposal(
        req,
        v4_snapshot(max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=2_000_001),
        NOW,
    )
    assert exceeded["decision"] == "HOLD"
    assert exceeded["holdReason"] == "BATCHER_FEE_EXCEEDED"
    assert exceeded["intent"] is None
    assert exceeded["vaultAbiVersion"] == 4
    assert exceeded["advisoryOnly"] is True

    # Negative batcher_fee_lovelace -> HOLD / BATCHER_FEE_EXCEEDED
    negative = evaluate_proposal(
        req,
        v4_snapshot(max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=-1),
        NOW,
    )
    assert negative["decision"] == "HOLD"
    assert negative["holdReason"] == "BATCHER_FEE_EXCEEDED"
    assert negative["intent"] is None

    # VaultPolicy enforces StrictInt and >= 0 for max_batcher_fee_lovelace
    base_limits = v4_snapshot().limits.model_dump()
    with pytest.raises(ValidationError):
        VaultPolicy(**{**base_limits, "max_batcher_fee_lovelace": -1})
    with pytest.raises(ValidationError):
        VaultPolicy(**{**base_limits, "max_batcher_fee_lovelace": 2000000.0})
    with pytest.raises(ValidationError):
        VaultPolicy(**{**base_limits, "max_batcher_fee_lovelace": True})


def test_abi_v4_proposal_id_determinism_and_tamper_evidence():
    req_v4 = v4_request(policy_version=4)
    snap_a = v4_snapshot(policy_version=4, max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=10_000)

    res_1 = proposal(req_v4, snap_a, NOW)
    res_2 = proposal(req_v4, snap_a, NOW)
    assert res_1["decision"] == "PROPOSE"
    assert len(res_1["proposalId"]) == 64
    assert res_1["proposalId"] == res_2["proposalId"]
    assert res_1["intent"]["proposal_id"] == res_1["proposalId"]

    # Matches direct compute_proposal_id call
    expected_id = compute_proposal_id(
        request=req_v4,
        snapshot=snap_a,
        offered_atoms=int(res_1["intent"]["offered_atoms"]),
        min_out_atoms=int(res_1["intent"]["min_out_atoms"]),
        order_expires_at_ms=res_1["intent"]["order_expires_at_ms"],
        expires_at_ms=res_1["intent"]["expires_at_ms"],
        cost_lovelace=int(res_1["costLovelace"]),
        net_benefit_lovelace=int(res_1["netBenefitLovelace"]),
    )
    assert res_1["proposalId"] == expected_id

    # Changing max_batcher_fee_lovelace changes proposal_id even with identical offered_atoms & batcher_fee
    snap_diff_cap = v4_snapshot(policy_version=4, max_batcher_fee_lovelace=2_500_000, batcher_fee_lovelace=10_000)
    res_diff_cap = proposal(req_v4, snap_diff_cap, NOW)
    assert res_diff_cap["decision"] == "PROPOSE"
    assert res_diff_cap["intent"]["offered_atoms"] == res_1["intent"]["offered_atoms"]
    assert res_diff_cap["proposalId"] != res_1["proposalId"]

    # Changing batcher_fee_lovelace changes proposal_id
    snap_diff_fee = v4_snapshot(policy_version=4, max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=15_000)
    res_diff_fee = proposal(req_v4, snap_diff_fee, NOW)
    assert res_diff_fee["decision"] == "PROPOSE"
    assert res_diff_fee["proposalId"] != res_1["proposalId"]

    # Supporting policy_version >= 4 (e.g. 5) also produces distinct deterministic proposal_id
    req_v5 = v4_request(policy_version=5)
    snap_v5 = v4_snapshot(policy_version=5, max_batcher_fee_lovelace=2_000_000, batcher_fee_lovelace=10_000)
    res_v5 = proposal(req_v5, snap_v5, NOW)
    assert res_v5["decision"] == "PROPOSE"
    assert res_v5["policyVersion"] == 5
    assert res_v5["proposalId"] != res_1["proposalId"]


def test_historical_dataset_loader_and_synthetic_classification(tmp_path: Path):
    assert HISTORICAL_DATA_PATH.exists(), "Expected fetched ada_usd_historical.json"
    dataset = load_historical_dataset(HISTORICAL_DATA_PATH, require_real=True)
    assert dataset.synthetic is False
    assert dataset.pair == "ADA/USD"
    assert dataset.observation_count == len(dataset.observations) == len(dataset.lovelace_per_token)
    assert dataset.observation_count >= 180
    assert classify_dataset(dataset.model_dump()) == REAL_HISTORICAL_DATA

    # Reject synthetic=True when require_real=True
    raw = json.loads(HISTORICAL_DATA_PATH.read_text(encoding="utf-8"))
    synth_file = tmp_path / "synthetic.json"
    synth_file.write_text(json.dumps({**raw, "synthetic": True}), encoding="utf-8")
    assert classify_dataset({**raw, "synthetic": True}) == SYNTHETIC_FIXTURE_ONLY
    with pytest.raises(ValueError, match="synthetic"):
        load_historical_dataset(synth_file, require_real=True)

    # Reject mismatched observation_count
    bad_count_file = tmp_path / "bad_count.json"
    bad_count_file.write_text(json.dumps({**raw, "observation_count": raw["observation_count"] - 1}), encoding="utf-8")
    with pytest.raises(ValueError, match="observation_count"):
        load_historical_dataset(bad_count_file, require_real=True)

    # Synthetic ADA/USDM fixture is explicitly labeled SYNTHETIC_FIXTURE_ONLY
    synth_bt = backtest(BacktestRequest(pair="ADA/USDM", lookbackDays=90, driftThresholdBps=150))
    assert synth_bt is not None
    assert synth_bt["dataSourceKind"] == SYNTHETIC_FIXTURE_ONLY
    assert synth_bt["synthetic"] is True


def test_walk_forward_backtest_on_real_ada_usd_historical_data(tmp_path: Path):
    req = BacktestRequest(pair="ADA/USD", lookbackDays=365, driftThresholdBps=150)
    result = backtest(req)
    assert result is not None
    assert result["advisoryOnly"] is True
    assert result["dataSourceKind"] == REAL_HISTORICAL_DATA
    assert result["synthetic"] is False
    assert result["source"] in {"binance", "coingecko"}
    assert result["holdReason"] is None
    assert result["metrics"]["observationCount"] == 365
    assert int(result["metrics"]["endingLovelace"]) > 0
    assert int(result["metrics"]["feesLovelace"]) >= 0
    # Deterministic replay
    assert backtest(req) == result

    # Missing historical dataset returns None (no silent fallback to synthetic)
    assert backtest(req, historical_path=tmp_path / "missing.json") is None

    # FastAPI endpoint exposes real ADA/USD backtest
    client = TestClient(app)
    res = client.post("/v1/backtest", json=req.model_dump())
    assert res.status_code == 200
    body = res.json()
    assert body["dataSourceKind"] == REAL_HISTORICAL_DATA
    assert body["synthetic"] is False
    assert body["metrics"]["observationCount"] == 365
