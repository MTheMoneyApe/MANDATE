import hmac
from fractions import Fraction
from math import gcd

import numpy as np
import pytest
from fastapi.testclient import TestClient

from quant_engine.backtest import backtest
from quant_engine.engine import estimates, min_out, proposal
from quant_engine.main import app
from quant_engine.models import BacktestRequest, ProposalRequest, Snapshot
from quant_engine.source import DOMAIN, accept_snapshot, load_snapshot

NOW = 1_800_000_100_000
REQUEST = ProposalRequest(
    vaultId="vault", vaultRef={"transaction_id": "11" * 32, "output_index": 1},
    threadNftUnit="ab" * 60, expectedNonce=7, policyVersion=2,
)
ADA = dict(policy="", name="")
TOKEN = dict(policy="cd" * 28, name="5553444d")


def sample(now=NOW, count=40, reverse=False) -> Snapshot:
    series = [1_000_000 * 107**i // 100**i for i in range(count)]
    if reverse:
        series.reverse()
    latest = series[-1] if series else 1_000_000
    rate = Fraction(latest, 1_000_000) if reverse else Fraction(1_000_000, latest)
    return Snapshot(
        abi_version=3, network="yaci", observed_at_ms=now, vault=REQUEST, state="Idle",
        agent_valid_until_ms=now+120_000, budget_day=now//86_400_000, trades_used=0,
        lovelace_used=0, last_execution_end_ms=None, offer_balance=100_000_000, ask_balance=3_000_000,
        limits=dict(max_trade_lovelace=4_000_000, max_daily_lovelace=10_000_000, max_trade_bps=2000,
                    max_slippage_bps=5, max_trades_per_day=3, min_vault_lovelace=2_000_000,
                    max_oracle_age_ms=30_000, cooldown_ms=60_000, max_order_lifetime_ms=30_000,
                    max_validity_ms=20_000),
        oracle=dict(ref={"transaction_id": "22"*32, "output_index": 0}, sequence=9,
                    observed_at_ms=now, numerator=rate.numerator, denominator=rate.denominator,
                    policy="33"*28, script="33"*28, name="4d414e444154455f4f5241434c455f5631", updater="44"*28,
                    offer=TOKEN if reverse else ADA, ask=ADA if reverse else TOKEN,
                    offer_decimals=6, ask_decimals=6),
        interval_ms=1_000,
        history=[dict(timestamp_ms=now-(count-i-1)*1000, token_ada_numerator=n, token_ada_denominator=1_000_000)
                 for i,n in enumerate(series)],
        fixed_fee_lovelace=1000, variable_fee_bps=10,
    )


def signed(path, snapshot, key):
    raw = snapshot.model_dump_json().encode()
    path.write_bytes(hmac.digest(key, DOMAIN + raw, "sha256").hex().encode() + b"\n" + raw)


def test_positive_clipping_and_abi():
    result = proposal(REQUEST, sample(), NOW)
    assert result["decision"] == "PROPOSE"
    intent = result["intent"]
    assert result["advisoryOnly"] and result["vaultAbiVersion"] == 3
    assert intent["expected_nonce"] == 7 and intent["policy_version"] == 2
    assert intent["vault_ref"] == REQUEST.vaultRef.model_dump()
    assert intent["oracle_sequence"] == 9
    assert intent["offered_atoms"] == "4000000"
    assert intent["expires_at_ms"] == NOW + 20_000
    assert int(result["costLovelace"]) == 5_000
    assert int(result["netBenefitLovelace"]) > 0


def test_reprices_fixed_cost_after_clipping():
    small = sample()
    small.fixed_fee_lovelace = 500_000
    assert proposal(REQUEST, small, NOW)["holdReason"] == "NON_POSITIVE_POST_CLIP_BENEFIT"
    small.limits.max_trade_lovelace = 20_000_000
    small.limits.max_daily_lovelace = 30_000_000
    assert proposal(REQUEST, small, NOW)["decision"] == "PROPOSE"


def test_minimum_vector_and_rounding():
    assert min_out(120_000_000, Fraction(163, 250), 100) == 77_457_600
    for quantity in range(1, 200):
        quote = quantity * Fraction(3, 7) * Fraction(9991, 10_000)
        assert min_out(quantity, Fraction(3, 7), 9) - 1 < quote <= min_out(quantity, Fraction(3, 7), 9)


def test_reverse_pair_quantities():
    s = sample(reverse=True)
    s.oracle.ask_decimals = 6
    result = proposal(REQUEST, s, NOW)
    assert result["decision"] == "PROPOSE"
    assert result["intent"]["offer"] == TOKEN
    assert result["intent"]["min_out_atoms"] == "3998000"


@pytest.mark.parametrize("count", [0, 29])
def test_history_gate(count):
    result = proposal(REQUEST, sample(count=count), NOW)
    assert result["holdReason"] == "INSUFFICIENT_HISTORY"
    assert result["observationCount"] == count


def test_stale_mismatch_and_unavailable():
    assert proposal(REQUEST, None, NOW)["holdReason"] == "UNAUTHENTICATED_DATA"
    assert proposal(REQUEST, sample(), NOW+30_000)["holdReason"] == "STALE_OR_FUTURE_DATA"
    assert proposal(REQUEST, sample(now=NOW+1), NOW)["holdReason"] == "STALE_OR_FUTURE_DATA"
    assert proposal(REQUEST.model_copy(update={"expectedNonce": 9}), sample(), NOW)["holdReason"] == "VAULT_BINDING_MISMATCH"


def test_inconsistent_prices_and_outliers():
    s = sample()
    s.history[-2].timestamp_ms -= 1
    assert proposal(REQUEST, s, NOW)["holdReason"] == "INCONSISTENT_DATA"
    s = sample()
    s.history[-1].token_ada_numerator *= 10
    assert proposal(REQUEST, s, NOW)["holdReason"] == "INCONSISTENT_DATA"
    v = Fraction(s.history[-1].token_ada_denominator, s.history[-1].token_ada_numerator)
    assert gcd(v.numerator, v.denominator) == 1
    s.oracle.numerator, s.oracle.denominator = v.numerator, v.denominator
    assert proposal(REQUEST, s, NOW)["holdReason"] == "PRICE_ANOMALY"


def test_budget_cooldown_and_pending():
    for changes in [{"trades_used": 3}, {"lovelace_used": 10_000_000},
                    {"last_execution_end_ms": NOW-59_999}, {"state": "PendingRebalance"},
                    {"agent_valid_until_ms": NOW}]:
        assert proposal(REQUEST, sample().model_copy(update=changes), NOW)["holdReason"] == "POLICY_BOUND"


def test_regularized_covariance_and_walk_forward():
    fit = estimates(np.array([[1.0, 1.0+i/30] for i in range(40)]))
    assert np.linalg.eigvalsh(fit.covariance).min() > 0
    assert fit.volatility[1] > 0 and fit.mean[0] == 0
    req = BacktestRequest(pair="ADA/USDM", lookbackDays=90, driftThresholdBps=150)
    result = backtest(req)
    assert "SYNTHETIC FIXTURE" in result["fixture"]
    assert result["metrics"]["rebalanceCount"] > 0
    assert int(result["metrics"]["feesLovelace"]) > 0
    short = backtest(req.model_copy(update={"lookbackDays": 29}))
    assert short["holdReason"] == "INSUFFICIENT_HISTORY"
    assert short["metrics"]["rebalanceCount"] == 0


def test_hmac_and_client_auth(tmp_path, monkeypatch):
    file = tmp_path / "snapshot"
    key = bytes(range(32))  # Test fixture only.
    signed(file, sample(), key)
    assert load_snapshot(file, key) is not None
    assert load_snapshot(file, bytes(32)) is None
    client = TestClient(app)
    monkeypatch.setenv("MANDATE_QUANT_API_KEY", "test-fixture-api")
    monkeypatch.setenv("MANDATE_QUANT_SNAPSHOT_FILE", str(file))
    monkeypatch.setenv("MANDATE_QUANT_SNAPSHOT_HMAC_HEX", key.hex())
    monkeypatch.setenv("MANDATE_QUANT_SNAPSHOT_STATE_DB", str(tmp_path / "cursors.sqlite"))
    monkeypatch.setenv("MANDATE_QUANT_SNAPSHOT_NETWORK", "yaci")
    monkeypatch.setenv("MANDATE_QUANT_ORACLE_POLICY", "33" * 28)
    monkeypatch.setenv("MANDATE_QUANT_ORACLE_UPDATER", "44" * 28)
    monkeypatch.setattr("quant_engine.main.now_ms", lambda: NOW)
    assert client.get("/health").status_code == 200
    assert client.post("/v1/proposals", json=REQUEST.model_dump()).status_code == 401
    headers = {"x-api-key": "test-fixture-api"}
    assert client.post("/v1/proposals", headers=headers, json=REQUEST.model_dump()).json()["decision"] == "PROPOSE"
    assert client.post("/v1/proposals", headers=headers, json={**REQUEST.model_dump(), "authenticated": True}).status_code == 422
    file.write_bytes(file.read_bytes() + b" ")
    assert client.post("/v1/proposals", headers=headers, json=REQUEST.model_dump()).json()["holdReason"] == "UNAUTHENTICATED_DATA"


    baseline = sample()
    for changed in (
        baseline.model_copy(update={"network": "preprod"}),
        baseline.model_copy(update={"oracle": baseline.oracle.model_copy(update={"updater": "55" * 28})}),
        baseline.model_copy(update={"oracle": baseline.oracle.model_copy(update={"sequence": 8})}),
        baseline.model_copy(update={"oracle": baseline.oracle.model_copy(update={"ref": REQUEST.vaultRef})}),
        baseline.model_copy(update={"offer_balance": baseline.offer_balance - 1}),
    ):
        signed(file, changed, key)
        result = client.post("/v1/proposals", headers=headers, json=REQUEST.model_dump()).json()
        assert result["decision"] == "HOLD"
        assert result["intent"] is None

    for changed in (
        REQUEST.model_copy(update={"expectedNonce": 6}),
        REQUEST.model_copy(update={"policyVersion": 1}),
    ):
        signed(file, baseline.model_copy(update={"vault": changed}), key)
        result = client.post("/v1/proposals", headers=headers, json=changed.model_dump()).json()
        assert result["holdReason"] == "UNAUTHENTICATED_DATA"
    signed(file, baseline, key)
    assert client.post("/v1/proposals", headers=headers, json=REQUEST.model_dump()).json()["decision"] == "PROPOSE"
    monkeypatch.setenv("MANDATE_QUANT_SNAPSHOT_STATE_DB", str(tmp_path))
    assert client.post("/v1/proposals", headers=headers, json=REQUEST.model_dump()).json()["decision"] == "HOLD"


def test_cursors_can_advance_and_survive_reopening(tmp_path):
    db = tmp_path / "cursors.sqlite"
    baseline = sample()

    def accept(snapshot):
        return accept_snapshot(snapshot, db, "yaci", "33" * 28, "44" * 28)

    assert accept(baseline)
    updated = sample(now=NOW + 1000)
    updated.oracle.sequence += 1
    assert not accept(updated)
    updated.oracle.ref.transaction_id = "66" * 32
    updated.vault = REQUEST.model_copy(deep=True)
    updated.vault.expectedNonce += 1
    updated.vault.policyVersion += 1
    updated.vault.vaultRef.transaction_id = "77" * 32
    assert accept(updated)
    assert not accept(baseline)
    assert accept(updated)


def test_authenticated_duplicate_keys_hold(tmp_path):
    file = tmp_path / "snapshot"
    key = bytes(range(32))
    raw = b'{"network":"preprod",' + sample().model_dump_json().encode()[1:]
    file.write_bytes(hmac.digest(key, DOMAIN + raw, "sha256").hex().encode() + b"\n" + raw)
    assert load_snapshot(file, key) is None
