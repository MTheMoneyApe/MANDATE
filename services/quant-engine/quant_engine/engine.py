"""Advisory allocation in ADA, with exact ledger amounts after optimization."""
import hashlib
import json
from dataclasses import dataclass
from fractions import Fraction
from math import floor, gcd

import numpy as np
from scipy.optimize import minimize_scalar

from .models import ProposalRequest, Snapshot

DAY_MS = 86_400_000
BPS = 10_000
MIN_OBSERVATIONS = 30
MAX_SNAPSHOT_AGE = 60_000
MAX_PROPOSAL_AGE = 30_000
PROPOSAL_ID_DOMAIN = b"MANDATE_PROPOSAL_V4\0"


def ceil_ratio(value: Fraction) -> int:
    return -(-value.numerator // value.denominator)


def min_out(offered: int, atomic_rate: Fraction, slippage_bps: int) -> int:
    return ceil_ratio(offered * atomic_rate * (BPS - slippage_bps) / BPS)


def compute_proposal_id(
    request: ProposalRequest,
    snapshot: Snapshot,
    offered_atoms: int,
    min_out_atoms: int,
    order_expires_at_ms: int,
    expires_at_ms: int,
    cost_lovelace: int,
    net_benefit_lovelace: int,
) -> str:
    """Compute a deterministic, tamper-evident SHA-256 proposal_id bound to ABI v4 fields."""
    o, p = snapshot.oracle, snapshot.limits
    canonical = {
        "abi_version": snapshot.abi_version,
        "vault_id": request.vaultId,
        "vault_ref": request.vaultRef.model_dump(),
        "thread_nft_unit": request.threadNftUnit,
        "expected_nonce": request.expectedNonce,
        "policy_version": request.policyVersion,
        "oracle_ref": o.ref.model_dump(),
        "oracle_sequence": o.sequence,
        "offer": o.offer.model_dump(),
        "ask": o.ask.model_dump(),
        "offered_atoms": str(offered_atoms),
        "min_out_atoms": str(min_out_atoms),
        "order_expires_at_ms": order_expires_at_ms,
        "expires_at_ms": expires_at_ms,
        "max_batcher_fee_lovelace": str(p.max_batcher_fee_lovelace),
        "batcher_fee_lovelace": str(snapshot.batcher_fee_lovelace),
        "cost_lovelace": str(cost_lovelace),
        "net_benefit_lovelace": str(net_benefit_lovelace),
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(PROPOSAL_ID_DOMAIN + encoded).hexdigest()


@dataclass
class Estimates:
    mean: np.ndarray
    covariance: np.ndarray
    volatility: np.ndarray


def estimates(prices: np.ndarray) -> Estimates:
    # Each column is a price in ADA and each step uses the same sampling cadence.
    returns = np.diff(np.log(prices), axis=0)
    weights = 0.94 ** np.arange(len(returns) - 1, -1, -1)
    weights /= weights.sum()
    mean = weights @ returns
    centered = returns - mean
    covariance = (centered.T * weights) @ centered
    volatility = np.sqrt(np.diag(covariance))
    covariance = 0.8 * covariance + 0.2 * np.diag(np.diag(covariance)) + np.eye(2) * 1e-10
    return Estimates(mean, covariance, volatility)


def anomalous(prices: np.ndarray) -> bool:
    changes = np.diff(np.log(prices[:, 1]))
    history = changes[:-1]
    center = np.median(history)
    mad = np.median(np.abs(history - center))
    return bool(np.any(np.abs(changes - center) > max(0.05, 8 * 1.4826 * mad)))


def optimize(stats: Estimates, offer_index: int, current: np.ndarray, variable_bps: int) -> float:
    direction = np.array([-1.0, 1.0]) if offer_index == 0 else np.array([1.0, -1.0])
    def objective(fraction: float) -> float:
        candidate = current + direction * fraction
        return float(2 * candidate @ stats.covariance @ candidate -
                     candidate @ stats.mean + fraction * variable_bps / BPS)
    result = minimize_scalar(objective, bounds=(0, float(current[offer_index])), method="bounded")
    return float(result.x) if result.success and objective(result.x) < objective(0) else 0.0


def proposal(request: ProposalRequest, snapshot: Snapshot | None, now: int) -> dict:
    vault_abi_version = (
        snapshot.abi_version
        if snapshot is not None
        else (4 if request.policyVersion >= 4 else 3)
    )
    response = {
        "abiVersion": "m04-v1", "vaultAbiVersion": vault_abi_version, "advisoryOnly": True,
        "decision": "HOLD", "observationCount": 0, "intent": None,
        "vaultRef": request.vaultRef.model_dump(), "threadNftUnit": request.threadNftUnit,
        "expectedNonce": request.expectedNonce, "policyVersion": request.policyVersion,
        "generatedAtMs": now,
    }
    def hold(reason: str) -> dict:
        return {**response, "holdReason": reason}

    if snapshot is None:
        return hold("UNAUTHENTICATED_DATA")
    if snapshot.vault != request:
        return hold("VAULT_BINDING_MISMATCH")
    o, p = snapshot.oracle, snapshot.limits
    if not (o.observed_at_ms <= snapshot.observed_at_ms <= now <= snapshot.observed_at_ms + MAX_SNAPSHOT_AGE):
        return hold("STALE_OR_FUTURE_DATA")
    if now - o.observed_at_ms >= p.max_oracle_age_ms:
        return hold("STALE_OR_FUTURE_DATA")
    offer_ada = not o.offer.policy and not o.offer.name
    ask_ada = not o.ask.policy and not o.ask.name
    token = o.ask if offer_ada else o.offer
    if (offer_ada == ask_ada or not token.policy or token.policy == request.threadNftUnit[:56]
            or (o.offer_decimals if offer_ada else o.ask_decimals) != 6
            or o.policy != o.script or gcd(o.numerator, o.denominator) != 1
            or p.max_daily_lovelace < p.max_trade_lovelace):
        return hold("INCONSISTENT_DATA")
    history = snapshot.history
    if any(b.timestamp_ms - a.timestamp_ms != snapshot.interval_ms for a, b in zip(history, history[1:])):
        return hold("INCONSISTENT_DATA")
    rate = Fraction(o.numerator, o.denominator)
    token_ada = 1 / rate if offer_ada else rate
    if history and (history[-1].timestamp_ms != o.observed_at_ms or
                    Fraction(history[-1].token_ada_numerator, history[-1].token_ada_denominator) != token_ada):
        return hold("INCONSISTENT_DATA")
    response["observationCount"] = len(history)
    if len(history) < MIN_OBSERVATIONS:
        return hold("INSUFFICIENT_HISTORY")

    if snapshot.batcher_fee_lovelace < 0 or snapshot.batcher_fee_lovelace > p.max_batcher_fee_lovelace:
        return hold("BATCHER_FEE_EXCEEDED")

    day = now // DAY_MS
    last_end = snapshot.last_execution_end_ms
    if (snapshot.state != "Idle" or snapshot.agent_valid_until_ms is None or snapshot.budget_day > day
            or (last_end is not None and (last_end == 0 or now < last_end + p.cooldown_ms))
            or (snapshot.budget_day == day and snapshot.trades_used >= p.max_trades_per_day)
            or p.max_trades_per_day == 0):
        return hold("POLICY_BOUND")
    order_end = min(now + MAX_PROPOSAL_AGE, now + p.max_order_lifetime_ms)
    end = min(order_end, now + p.max_validity_ms, o.observed_at_ms + p.max_oracle_age_ms,
              snapshot.agent_valid_until_ms, (day + 1) * DAY_MS)
    if end <= now:
        return hold("POLICY_BOUND")
    prices = np.array([[1.0, s.token_ada_numerator / s.token_ada_denominator] for s in history])
    if anomalous(prices):
        return hold("PRICE_ANOMALY")
    stats = estimates(prices)
    rate_atoms = rate * Fraction(10**o.ask_decimals, 10**o.offer_decimals)
    offer_value = Fraction(1) if offer_ada else rate_atoms
    ask_value = 1 / rate_atoms if offer_ada else Fraction(1)
    capital = floor(snapshot.offer_balance * offer_value)
    total = capital + floor(snapshot.ask_balance * ask_value)
    ada_balance = snapshot.offer_balance if offer_ada else snapshot.ask_balance
    if capital <= 0 or total <= 0 or ada_balance < p.min_vault_lovelace + snapshot.batcher_fee_lovelace:
        return hold("POLICY_BOUND")
    offer_index = 0 if offer_ada else 1
    current = np.empty(2)
    current[offer_index] = capital / total
    current[1 - offer_index] = 1 - current[offer_index]
    desired = floor(Fraction.from_float(optimize(stats, offer_index, current, snapshot.variable_fee_bps))
                    * total / offer_value)
    used = snapshot.lovelace_used if snapshot.budget_day == day else 0
    limit = min(p.max_trade_lovelace, p.max_daily_lovelace - used, capital * p.max_trade_bps // BPS)
    reserve = (
        max(0, snapshot.offer_balance - p.min_vault_lovelace - snapshot.batcher_fee_lovelace)
        if offer_ada
        else snapshot.offer_balance
    )
    offered = min(desired, reserve, floor(Fraction(limit) / offer_value))
    if offered <= 0:
        return hold("POLICY_BOUND" if desired > 0 else "DRIFT_WITHIN_BAND")
    minimum = min_out(offered, rate_atoms, p.max_slippage_bps)
    if minimum > 2**64 - 1 - snapshot.ask_balance:
        return hold("POLICY_BOUND")
    debit = ceil_ratio(offered * offer_value)
    credit = floor(minimum * ask_value)
    fees = (
        snapshot.fixed_fee_lovelace
        + snapshot.batcher_fee_lovelace
        + ceil_ratio(Fraction(debit * snapshot.variable_fee_bps, BPS))
    )
    # Reprice the actual clipped debit and conservative credit, including their
    # risk impact. Only the model is floating point; money rounds conservatively.
    after = current.copy()
    after[offer_index] -= debit / total
    after[1 - offer_index] += credit / total
    risk = ceil_ratio(Fraction.from_float(
        2 * float(after @ stats.covariance @ after - current @ stats.covariance @ current)
    ) * total)
    modeled = floor(credit * Fraction.from_float(float(stats.mean[1 - offer_index])) -
                    debit * Fraction.from_float(float(stats.mean[offer_index])))
    net = credit - debit + modeled - fees - risk
    if net <= 0:
        return hold("NON_POSITIVE_POST_CLIP_BENEFIT")
    proposal_id = compute_proposal_id(
        request=request,
        snapshot=snapshot,
        offered_atoms=offered,
        min_out_atoms=minimum,
        order_expires_at_ms=order_end,
        expires_at_ms=end,
        cost_lovelace=fees,
        net_benefit_lovelace=net,
    )
    return {**response, "decision": "PROPOSE", "proposalId": proposal_id, "costLovelace": str(fees),
            "netBenefitLovelace": str(net), "intent": {
                "proposal_id": proposal_id,
                "vault_ref": request.vaultRef.model_dump(), "expected_nonce": request.expectedNonce,
                "policy_version": request.policyVersion, "oracle_ref": o.ref.model_dump(),
                "oracle_sequence": o.sequence, "offer": o.offer.model_dump(), "ask": o.ask.model_dump(),
                "offered_atoms": str(offered), "min_out_atoms": str(minimum),
                "max_batcher_fee_lovelace": str(p.max_batcher_fee_lovelace),
                "batcher_fee_lovelace": str(snapshot.batcher_fee_lovelace),
                "order_expires_at_ms": order_end, "expires_at_ms": end,
            }}


evaluate_proposal = proposal
