#!/usr/bin/env python3
"""M11-G.2 / M11-G.5: Typed Market Registry and Vault ABI v4 Integration Readiness Evaluator (offline, fail-closed)."""
from __future__ import annotations

import argparse
import dataclasses
import enum
import hashlib
import json
import pathlib
import sys
from typing import Any

_SCRIPTS_DIR = str(pathlib.Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

import m11_preprod_discovery as disc  # noqa: E402

SUPPORTED_NETWORK = "preprod"
SUPPORTED_NETWORK_MAGIC = 1
SUPPORTED_DEX_PROTOCOL = "minswap-v2"
SUPPORTED_DATUM_VERSION = "PoolV2.Datum"
VAULT_ABI_VERSION = 4
DEFAULT_MAX_ORACLE_AGE_MS = 1_800_000


class MarketState(str, enum.Enum):
    DISCOVERED = "DISCOVERED"
    VERIFIED = "VERIFIED"
    UNSUPPORTED = "UNSUPPORTED"
    BLOCKED = "BLOCKED"


class DataProvenance(str, enum.Enum):
    REAL_PREPROD_DISCOVERY = "REAL_PREPROD_DISCOVERY"
    SYNTHETIC_FIXTURE = "SYNTHETIC_FIXTURE"


@dataclasses.dataclass(frozen=True)
class PoolIdentity:
    pool_ref: str
    address: str
    script_hash: str | None
    auth_token_unit: str
    auth_token_qty: int | None


@dataclasses.dataclass(frozen=True)
class ObservedReserves:
    reserve_a: int | None
    reserve_b: int | None
    utxo_reserve_a: int | None
    utxo_reserve_b: int | None
    total_liquidity: int | None
    fee_a: list[int] | None
    fee_b: list[int] | None
    dynamic_fee_enabled: bool | None


@dataclasses.dataclass(frozen=True)
class OracleIdentity:
    source: str | None
    label: str | None
    unit: str | None
    address: str | None
    provenance_kind: str
    price_raw: int | None
    created_ms: int | None
    expiry_ms: int | None


@dataclasses.dataclass(frozen=True)
class FreshnessInfo:
    tip_time_s: int | None
    pool_block_time_s: int | None
    pool_age_s: int | None
    oracle_age_ms: int | None
    max_oracle_age_ms: int
    is_fresh: bool


@dataclasses.dataclass(frozen=True)
class MarketRegistryEntry:
    registry_id: str
    provenance: DataProvenance
    is_synthetic: bool
    network: str | None
    network_magic: int | None
    offer_asset: str | None
    ask_asset: str | None
    dex_protocol: str
    pool_identity: PoolIdentity
    datum_version: str
    observed_reserves: ObservedReserves
    oracle_identity: OracleIdentity | None
    freshness: FreshnessInfo
    evidence_hash: str
    state: MarketState
    execution_authorized: bool
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        data = dataclasses.asdict(self)
        data["provenance"] = self.provenance.value
        data["state"] = self.state.value
        return data


def canonical_evidence_hash(payload: Any) -> str:
    """Compute deterministic SHA-256 over canonical JSON representation."""
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _is_int(val: Any) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _select_best_oracle(
    oracles: Any,
    tip_time_s: int | None,
    max_oracle_age_ms: int,
) -> tuple[OracleIdentity | None, int | None, bool, list[str]]:
    """Select the freshest valid oracle observation or return fail-closed reasons."""
    if not isinstance(oracles, list) or not oracles:
        return None, None, False, ["NO_ORACLE_EVIDENCE"]

    if not _is_int(tip_time_s) or tip_time_s <= 0:
        return None, None, False, ["INCOMPLETE_EVIDENCE_TIP_TIME"]

    now_ms = int(tip_time_s) * 1000
    valid_candidates: list[tuple[int, OracleIdentity, int]] = []
    rejection_reasons: list[str] = []

    for oracle in oracles:
        if not isinstance(oracle, dict):
            rejection_reasons.append("INVALID_ORACLE_RECORD")
            continue
        source = oracle.get("source")
        label = oracle.get("label")
        unit = oracle.get("unit")
        address = oracle.get("address")
        status = oracle.get("status")
        obs = oracle.get("observation")

        if status != "PASS" or not isinstance(obs, dict):
            for r in oracle.get("reasons") or []:
                if isinstance(r, str):
                    rejection_reasons.append(r)
            if not oracle.get("reasons"):
                rejection_reasons.append("ORACLE_NOT_PASS")
            continue

        price_raw = obs.get("price_raw")
        created_ms = obs.get("created_ms")
        expiry_ms = obs.get("expiry_ms")
        block_time = obs.get("block_time")

        if not (_is_int(price_raw) and _is_int(created_ms) and _is_int(expiry_ms) and _is_int(block_time)):
            rejection_reasons.append("INCOMPLETE_ORACLE_OBSERVATION")
            continue
        if price_raw <= 0:
            rejection_reasons.append("ORACLE_NON_POSITIVE_PRICE")
            continue
        if created_ms > now_ms:
            rejection_reasons.append("ORACLE_FUTURE_TIMESTAMP")
            continue
        if expiry_ms <= now_ms:
            rejection_reasons.append("ORACLE_EXPIRED")
            continue
        age_ms = now_ms - created_ms
        if age_ms > max_oracle_age_ms:
            rejection_reasons.append("ORACLE_STALE")
            continue
        if block_time <= 0 or block_time > int(tip_time_s):
            rejection_reasons.append("ORACLE_INVALID_BLOCK_TIMESTAMP")
            continue

        ident = OracleIdentity(
            source=source if isinstance(source, str) else None,
            label=label if isinstance(label, str) else None,
            unit=unit if isinstance(unit, str) else None,
            address=address if isinstance(address, str) else None,
            provenance_kind=f"charli3:{source}" if isinstance(source, str) else "unknown",
            price_raw=price_raw,
            created_ms=created_ms,
            expiry_ms=expiry_ms,
        )
        valid_candidates.append((created_ms, ident, age_ms))

    if not valid_candidates:
        dedup = list(dict.fromkeys(rejection_reasons or ["NO_FRESH_AUTHENTICATED_ORACLE"]))
        return None, None, False, dedup

    valid_candidates.sort(key=lambda item: item[0], reverse=True)
    _, best_ident, best_age_ms = valid_candidates[0]
    return best_ident, best_age_ms, True, []


def _extract_tip_time(report: dict[str, Any]) -> int | None:
    tip_end = report.get("tip_end")
    tip_start = report.get("tip_start")
    if isinstance(tip_end, dict) and _is_int(tip_end.get("time")) and tip_end["time"] > 0:
        return int(tip_end["time"])
    if isinstance(tip_start, dict) and _is_int(tip_start.get("time")) and tip_start["time"] > 0:
        return int(tip_start["time"])
    return None


def _build_blocked_fallback_entry(
    report: dict[str, Any],
    provenance: DataProvenance,
    max_oracle_age_ms: int,
    reasons: list[str],
) -> MarketRegistryEntry:
    tip_time_s = _extract_tip_time(report) if isinstance(report, dict) else None
    network = report.get("network") if isinstance(report, dict) else None
    network_magic = report.get("network_magic") if isinstance(report, dict) else None
    return MarketRegistryEntry(
        registry_id=f"{network or 'unknown'}:{SUPPORTED_DEX_PROTOCOL}:unverified",
        provenance=provenance,
        is_synthetic=(provenance == DataProvenance.SYNTHETIC_FIXTURE),
        network=network if isinstance(network, str) else None,
        network_magic=network_magic if _is_int(network_magic) else None,
        offer_asset=None,
        ask_asset=None,
        dex_protocol=SUPPORTED_DEX_PROTOCOL,
        pool_identity=PoolIdentity(
            pool_ref="",
            address="",
            script_hash=None,
            auth_token_unit=disc.MSP_UNIT,
            auth_token_qty=None,
        ),
        datum_version=SUPPORTED_DATUM_VERSION,
        observed_reserves=ObservedReserves(
            reserve_a=None,
            reserve_b=None,
            utxo_reserve_a=None,
            utxo_reserve_b=None,
            total_liquidity=None,
            fee_a=None,
            fee_b=None,
            dynamic_fee_enabled=None,
        ),
        oracle_identity=None,
        freshness=FreshnessInfo(
            tip_time_s=tip_time_s,
            pool_block_time_s=None,
            pool_age_s=None,
            oracle_age_ms=None,
            max_oracle_age_ms=max_oracle_age_ms,
            is_fresh=False,
        ),
        evidence_hash=canonical_evidence_hash(report),
        state=MarketState.BLOCKED,
        execution_authorized=False,
        reasons=list(dict.fromkeys(reasons)),
    )


def build_market_registry(
    report: dict[str, Any],
    *,
    provenance: DataProvenance = DataProvenance.REAL_PREPROD_DISCOVERY,
    max_oracle_age_ms: int = DEFAULT_MAX_ORACLE_AGE_MS,
) -> list[MarketRegistryEntry]:
    """GATE 1: Build typed MarketRegistryEntry records from an M11-G.1B discovery report."""
    if not isinstance(report, dict):
        return [
            _build_blocked_fallback_entry(
                {"raw": str(type(report).__name__)},
                provenance,
                max_oracle_age_ms,
                ["INCOMPLETE_EVIDENCE_INVALID_REPORT"],
            )
        ]

    is_synthetic = provenance == DataProvenance.SYNTHETIC_FIXTURE
    network = report.get("network")
    network_magic = report.get("network_magic")
    tip_time_s = _extract_tip_time(report)
    tusdm_disc = report.get("tusdm_discovery")
    pools = report.get("minswap_pools")
    oracles = report.get("oracles")

    global_block_reasons: list[str] = []
    if network != SUPPORTED_NETWORK or network_magic != SUPPORTED_NETWORK_MAGIC:
        global_block_reasons.append("WRONG_NETWORK_IDENTITY")
    if not isinstance(report.get("tip_start"), dict) or not isinstance(report.get("tip_end"), dict) or tip_time_s is None:
        global_block_reasons.append("INCOMPLETE_EVIDENCE_TIP")
    if not isinstance(tusdm_disc, dict):
        global_block_reasons.append("INCOMPLETE_EVIDENCE_TUSDM_DISCOVERY")
    else:
        if tusdm_disc.get("unit") != disc.TUSDM_UNIT:
            global_block_reasons.append("WRONG_TUSDM_ASSET_IDENTITY")
        if tusdm_disc.get("truncated"):
            global_block_reasons.append("TUSDM_HOLDERS_TRUNCATED")
        for r in tusdm_disc.get("reasons") or []:
            if isinstance(r, str):
                global_block_reasons.append(r)

    if not isinstance(pools, list) or not pools:
        reasons = global_block_reasons + ["NO_DISCOVERED_POOL_EVIDENCE"]
        return [_build_blocked_fallback_entry(report, provenance, max_oracle_age_ms, reasons)]

    oracle_ident, oracle_age_ms, oracle_fresh, oracle_reasons = _select_best_oracle(
        oracles, tip_time_s, max_oracle_age_ms
    )

    entries: list[MarketRegistryEntry] = []
    for pool in pools:
        if not isinstance(pool, dict):
            entries.append(
                _build_blocked_fallback_entry(
                    report, provenance, max_oracle_age_ms, global_block_reasons + ["INVALID_POOL_RECORD"]
                )
            )
            continue

        block_reasons = list(global_block_reasons)
        unsupported_reasons: list[str] = []

        dex_protocol = pool.get("dex_protocol", SUPPORTED_DEX_PROTOCOL)
        datum_version = pool.get("datum_version", SUPPORTED_DATUM_VERSION)
        if dex_protocol != SUPPORTED_DEX_PROTOCOL:
            unsupported_reasons.append("UNSUPPORTED_DEX_PROTOCOL")
        if datum_version != SUPPORTED_DATUM_VERSION:
            unsupported_reasons.append("UNSUPPORTED_DATUM_VERSION")

        pool_ref = pool.get("pool_ref")
        address = pool.get("address")
        if not isinstance(pool_ref, str) or "#" not in pool_ref or not isinstance(address, str) or not address:
            block_reasons.append("INCOMPLETE_EVIDENCE_POOL_REF")
            cred = None
        else:
            cred = disc.decode_bech32_payment_credential(address)
            if not cred or not cred["is_script_payment"] or cred["payment_hash_hex"] != disc.MINSWAP_V2_POOL_SCRIPT_HASH:
                block_reasons.append("WRONG_POOL_SCRIPT_IDENTITY")

        msp_qty = pool.get("msp_utxo_qty")
        tusdm_qty = pool.get("tusdm_utxo_qty")
        if msp_qty != 1:
            block_reasons.append("WRONG_MSP_AUTH_TOKEN_COUNT")
        if not _is_int(tusdm_qty) or tusdm_qty <= 0:
            block_reasons.append("MISSING_OR_ZERO_TUSDM_IN_UTXO")

        datum = pool.get("datum")
        if not isinstance(datum, dict):
            block_reasons.append("INCOMPLETE_EVIDENCE_POOL_DATUM")
            asset_a = asset_b = None
            reserve_a = reserve_b = utxo_reserve_a = utxo_reserve_b = total_liquidity = None
            fee_a = fee_b = None
            dynamic_fee_enabled = None
        else:
            asset_a = datum.get("asset_a")
            asset_b = datum.get("asset_b")
            reserve_a = datum.get("reserve_a")
            reserve_b = datum.get("reserve_b")
            utxo_reserve_a = datum.get("utxo_reserve_a")
            utxo_reserve_b = datum.get("utxo_reserve_b")
            total_liquidity = datum.get("total_liquidity")
            fee_a = datum.get("fee_a")
            fee_b = datum.get("fee_b")
            dynamic_fee_enabled = datum.get("dynamic_fee_enabled")

            if not isinstance(asset_a, str) or not isinstance(asset_b, str) or asset_a == asset_b:
                block_reasons.append("INVALID_POOL_ASSET_PAIR")
            elif disc.TUSDM_UNIT not in (asset_a, asset_b):
                block_reasons.append("WRONG_PAIR_TUSDM_MISSING")

            if not _is_int(total_liquidity) or total_liquidity <= 0:
                block_reasons.append("ZERO_OR_NON_POSITIVE_LIQUIDITY")
            if not _is_int(reserve_a) or reserve_a <= 0 or not _is_int(reserve_b) or reserve_b <= 0:
                block_reasons.append("ZERO_OR_NON_POSITIVE_RESERVES")
            elif (
                not _is_int(utxo_reserve_a)
                or not _is_int(utxo_reserve_b)
                or utxo_reserve_a < reserve_a
                or utxo_reserve_b < reserve_b
            ):
                block_reasons.append("RESERVE_UTXO_MISMATCH")

            if not isinstance(fee_a, list) or not isinstance(fee_b, list) or not fee_a or not fee_b:
                block_reasons.append("INCOMPLETE_EVIDENCE_FEES")

            if dynamic_fee_enabled is True:
                unsupported_reasons.append("UNSUPPORTED_DYNAMIC_FEE_MODEL")
            elif dynamic_fee_enabled is not False:
                block_reasons.append("INCOMPLETE_EVIDENCE_DYNAMIC_FEE_FLAG")

        block_info = pool.get("block")
        pool_block_time_s = None
        pool_age_s = None
        if not isinstance(block_info, dict) or not _is_int(block_info.get("time")) or block_info["time"] <= 0:
            block_reasons.append("INCOMPLETE_EVIDENCE_POOL_BLOCK")
        else:
            pool_block_time_s = int(block_info["time"])
            if tip_time_s is not None:
                if pool_block_time_s > tip_time_s:
                    block_reasons.append("INVALID_POOL_BLOCK_TIMESTAMP")
                else:
                    pool_age_s = tip_time_s - pool_block_time_s

        if not oracle_fresh:
            block_reasons.extend(oracle_reasons)

        pool_status = pool.get("status")
        if pool_status not in ("PASS", "BLOCKED", "DISCOVERED"):
            block_reasons.append("INCOMPLETE_EVIDENCE_POOL_STATUS")

        if pool_status == "DISCOVERED" and not block_reasons and not unsupported_reasons:
            state = MarketState.DISCOVERED
        elif block_reasons:
            state = MarketState.BLOCKED
        elif unsupported_reasons:
            state = MarketState.UNSUPPORTED
        else:
            state = MarketState.VERIFIED

        all_reasons = list(dict.fromkeys(block_reasons + unsupported_reasons))
        evidence_payload = {
            "network": network,
            "network_magic": network_magic,
            "tip_start": report.get("tip_start"),
            "tip_end": report.get("tip_end"),
            "pool": pool,
            "oracle": dataclasses.asdict(oracle_ident) if oracle_ident else None,
        }
        entry = MarketRegistryEntry(
            registry_id=f"{network or 'unknown'}:{dex_protocol}:{pool_ref or 'unknown'}",
            provenance=provenance,
            is_synthetic=is_synthetic,
            network=network if isinstance(network, str) else None,
            network_magic=network_magic if _is_int(network_magic) else None,
            offer_asset=asset_a if isinstance(asset_a, str) else None,
            ask_asset=asset_b if isinstance(asset_b, str) else None,
            dex_protocol=str(dex_protocol),
            pool_identity=PoolIdentity(
                pool_ref=pool_ref if isinstance(pool_ref, str) else "",
                address=address if isinstance(address, str) else "",
                script_hash=cred["payment_hash_hex"] if cred else None,
                auth_token_unit=disc.MSP_UNIT,
                auth_token_qty=msp_qty if _is_int(msp_qty) else None,
            ),
            datum_version=str(datum_version),
            observed_reserves=ObservedReserves(
                reserve_a=reserve_a if _is_int(reserve_a) else None,
                reserve_b=reserve_b if _is_int(reserve_b) else None,
                utxo_reserve_a=utxo_reserve_a if _is_int(utxo_reserve_a) else None,
                utxo_reserve_b=utxo_reserve_b if _is_int(utxo_reserve_b) else None,
                total_liquidity=total_liquidity if _is_int(total_liquidity) else None,
                fee_a=fee_a if isinstance(fee_a, list) else None,
                fee_b=fee_b if isinstance(fee_b, list) else None,
                dynamic_fee_enabled=dynamic_fee_enabled if isinstance(dynamic_fee_enabled, bool) else None,
            ),
            oracle_identity=oracle_ident,
            freshness=FreshnessInfo(
                tip_time_s=tip_time_s,
                pool_block_time_s=pool_block_time_s,
                pool_age_s=pool_age_s,
                oracle_age_ms=oracle_age_ms,
                max_oracle_age_ms=max_oracle_age_ms,
                is_fresh=bool(oracle_fresh and pool_age_s is not None and pool_age_s >= 0),
            ),
            evidence_hash=canonical_evidence_hash(evidence_payload),
            state=state,
            execution_authorized=False,
            reasons=all_reasons,
        )
        entries.append(entry)

    return entries


def build_pending_requirements() -> list[dict[str, Any]]:
    """Return Vault ABI v4 vs Minswap V2 integration component status."""
    return [
        {
            "component": "batcher",
            "status": "IMPLEMENTED",
            "vault_abi_v4_implementation": (
                "escrow.ak and settings.ak enforce bounded batcher_fee_lovelace > 0, "
                "<= policy.max_batcher_fee_lovelace, and <= settings.global_max_batcher_fee_lovelace"
            ),
            "minswap_v2_requirement": "Minswap V2 OrderV2 requires non-zero batcher fee (> 0 lovelace) for off-chain batchers",
            "action_required": "None on-chain (implemented in Vault ABI v4); requires live Preprod verification",
        },
        {
            "component": "escrow",
            "status": "IMPLEMENTED",
            "vault_abi_v4_implementation": (
                "minswap_v2_adapter.ak dedicated settlement adapter with VaultPolicy.order_script, "
                "MinswapOrderDatum, and adapter_script receiver/canceller invariants"
            ),
            "minswap_v2_requirement": "Order UTxO locked at Minswap V2 Order script with Minswap OrderV2 datum",
            "action_required": "None on-chain (implemented in Vault ABI v4); requires live Preprod verification",
        },
        {
            "component": "settlement",
            "status": "IMPLEMENTED",
            "vault_abi_v4_implementation": (
                "SettleRebalance + minswap_v2_adapter SettleOrder verifying end <= order.deadline, "
                "received >= order.expected_min_out, order_deposit_lovelace return, and nonce + 1"
            ),
            "minswap_v2_requirement": "Asynchronous two-step batcher execution returning swapped assets to receiver address",
            "action_required": "None on-chain (implemented in Vault ABI v4); requires live Preprod verification",
        },
        {
            "component": "recovery",
            "status": "IMPLEMENTED",
            "vault_abi_v4_implementation": (
                "CancelRebalance + minswap_v2_adapter CancelOrder authorized by owner_pkh anytime "
                "or any keeper when start >= order.deadline (even with agent == None)"
            ),
            "minswap_v2_requirement": "Minswap V2 order cancellation requires spending OrderV2 UTxO with CancelOrder redeemer",
            "action_required": "None on-chain (implemented in Vault ABI v4); requires live Preprod verification",
        },
        {
            "component": "oracle",
            "status": "IMPLEMENTED",
            "vault_abi_v4_implementation": (
                "MANDATE_ORACLE_V1 FeedDatum authenticated against settings.authorized_oracles "
                "with rational bounds (<= 10^18, gcd == 1) and strict freshness checks"
            ),
            "minswap_v2_requirement": "Preprod Charli3 legacy/ODV feeds emit GenericData PriceData maps; Orcfax is undeployed on Preprod",
            "action_required": "None on-chain (implemented in Vault ABI v4); requires live Preprod oracle publisher deployment",
        },
    ]


def evaluate_market_readiness(
    report: dict[str, Any] | None,
    *,
    provenance: DataProvenance = DataProvenance.REAL_PREPROD_DISCOVERY,
    allow_synthetic: bool = False,
    max_oracle_age_ms: int = DEFAULT_MAX_ORACLE_AGE_MS,
    vault_abi_version: int = VAULT_ABI_VERSION,
) -> dict[str, Any]:
    """GATE 2: Evaluate market integration readiness fail-closed against Vault ABI v4."""
    if report is None:
        entry = _build_blocked_fallback_entry(
            {},
            provenance,
            max_oracle_age_ms,
            ["MISSING_DISCOVERY_REPORT"],
        )
        return {
            "mission": "M11-G.5",
            "vault_abi_version": vault_abi_version,
            "provenance": provenance.value,
            "is_synthetic": provenance == DataProvenance.SYNTHETIC_FIXTURE,
            "quant_engine_advisory_only": True,
            "execution_authorized": False,
            "registry_state": MarketState.BLOCKED.value,
            "execution_compatibility": MarketState.BLOCKED.value,
            "overall_readiness": MarketState.BLOCKED.value,
            "reasons": ["MISSING_DISCOVERY_REPORT"],
            "registry": [entry.to_dict()],
            "compatibility_matrix": {
                "vault_abi_version": vault_abi_version,
                "target_protocol": SUPPORTED_DEX_PROTOCOL,
                "compatible": False,
                "status": MarketState.BLOCKED.value,
                "reason": "MISSING_DISCOVERY_REPORT",
            },
            "pending_requirements": build_pending_requirements(),
        }

    if provenance == DataProvenance.SYNTHETIC_FIXTURE and not allow_synthetic:
        entry = _build_blocked_fallback_entry(
            report if isinstance(report, dict) else {},
            provenance,
            max_oracle_age_ms,
            ["SYNTHETIC_FIXTURE_REJECTED"],
        )
        return {
            "mission": "M11-G.5",
            "vault_abi_version": vault_abi_version,
            "provenance": provenance.value,
            "is_synthetic": True,
            "quant_engine_advisory_only": True,
            "execution_authorized": False,
            "registry_state": MarketState.BLOCKED.value,
            "execution_compatibility": MarketState.BLOCKED.value,
            "overall_readiness": MarketState.BLOCKED.value,
            "reasons": ["SYNTHETIC_FIXTURE_REJECTED"],
            "registry": [entry.to_dict()],
            "compatibility_matrix": {
                "vault_abi_version": vault_abi_version,
                "target_protocol": SUPPORTED_DEX_PROTOCOL,
                "compatible": False,
                "status": MarketState.BLOCKED.value,
                "reason": "SYNTHETIC_FIXTURE_REJECTED",
            },
            "pending_requirements": build_pending_requirements(),
        }

    entries = build_market_registry(
        report,
        provenance=provenance,
        max_oracle_age_ms=max_oracle_age_ms,
    )

    verified_entries = [e for e in entries if e.state == MarketState.VERIFIED]
    unsupported_entries = [e for e in entries if e.state == MarketState.UNSUPPORTED]
    discovered_entries = [e for e in entries if e.state == MarketState.DISCOVERED]

    if verified_entries:
        registry_state = MarketState.VERIFIED
    elif unsupported_entries:
        registry_state = MarketState.UNSUPPORTED
    elif discovered_entries:
        registry_state = MarketState.DISCOVERED
    else:
        registry_state = MarketState.BLOCKED

    extra_reasons: list[str] = []
    if vault_abi_version != VAULT_ABI_VERSION:
        compatible = False
        extra_reasons.append(f"UNSUPPORTED_VAULT_ABI_VERSION_{vault_abi_version}")
        execution_compatibility = (
            MarketState.UNSUPPORTED
            if registry_state in (MarketState.VERIFIED, MarketState.UNSUPPORTED)
            else MarketState.BLOCKED
        )
        overall_readiness = (
            MarketState.UNSUPPORTED if registry_state == MarketState.VERIFIED else registry_state
        )
        compat_reason = (
            f"Vault ABI v{vault_abi_version} is incompatible with Minswap V2; "
            f"Vault ABI v{VAULT_ABI_VERSION} (minswap_v2_adapter + bounded batcher_fee_lovelace + MANDATE_ORACLE_V1) is required."
        )
    elif registry_state == MarketState.VERIFIED:
        compatible = True
        execution_compatibility = MarketState.VERIFIED
        overall_readiness = MarketState.VERIFIED
        compat_reason = (
            "Vault ABI v4 (bounded batcher_fee_lovelace, minswap_v2_adapter settlement/recovery, "
            "and MANDATE_ORACLE_V1 FeedDatum) is compatible with verified Minswap V2 pool evidence; "
            "offline readiness evaluator never authorizes live execution."
        )
    elif registry_state == MarketState.UNSUPPORTED:
        compatible = False
        execution_compatibility = MarketState.UNSUPPORTED
        overall_readiness = MarketState.UNSUPPORTED
        compat_reason = "Market pool or protocol parameters are unsupported under Vault ABI v4."
    else:
        compatible = False
        execution_compatibility = MarketState.BLOCKED
        overall_readiness = registry_state
        compat_reason = "Market evidence is incomplete, stale, unverified, or blocked; fail-closed."

    all_reasons = list(
        dict.fromkeys([r for e in entries for r in e.reasons] + extra_reasons)
    )

    return {
        "mission": "M11-G.5",
        "vault_abi_version": vault_abi_version,
        "provenance": provenance.value,
        "is_synthetic": provenance == DataProvenance.SYNTHETIC_FIXTURE,
        "quant_engine_advisory_only": True,
        "execution_authorized": False,
        "registry_state": registry_state.value,
        "execution_compatibility": execution_compatibility.value,
        "overall_readiness": overall_readiness.value,
        "reasons": all_reasons,
        "registry": [e.to_dict() for e in entries],
        "compatibility_matrix": {
            "vault_abi_version": vault_abi_version,
            "target_protocol": SUPPORTED_DEX_PROTOCOL,
            "compatible": compatible,
            "status": execution_compatibility.value,
            "reason": compat_reason,
        },
        "pending_requirements": build_pending_requirements(),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="M11-G.5 offline typed market registry and Vault ABI v4 integration readiness evaluator"
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--report", help="Path to real M11-G.1B discovery JSON report")
    group.add_argument("--synthetic-fixture", help="Path to synthetic test fixture JSON (requires --allow-synthetic)")
    parser.add_argument(
        "--allow-synthetic",
        action="store_true",
        help="Explicitly allow evaluating a synthetic fixture (still sets execution_authorized=False)",
    )
    parser.add_argument("--max-oracle-age-ms", type=int, default=DEFAULT_MAX_ORACLE_AGE_MS)
    parser.add_argument("--vault-abi-version", type=int, default=VAULT_ABI_VERSION)
    parser.add_argument("--out", help="Optional path to write structured readiness JSON report")
    args = parser.parse_args(argv)

    source_path = pathlib.Path(args.report or args.synthetic_fixture)
    provenance = (
        DataProvenance.SYNTHETIC_FIXTURE if args.synthetic_fixture else DataProvenance.REAL_PREPROD_DISCOVERY
    )
    if not source_path.is_file():
        report = None
    else:
        raw = source_path.read_text(encoding="utf-8")
        report = json.loads(raw)

    result = evaluate_market_readiness(
        report,
        provenance=provenance,
        allow_synthetic=args.allow_synthetic,
        max_oracle_age_ms=args.max_oracle_age_ms,
        vault_abi_version=args.vault_abi_version,
    )
    rendered = json.dumps(result, indent=2) + "\n"
    if args.out:
        pathlib.Path(args.out).write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
