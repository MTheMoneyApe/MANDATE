#!/usr/bin/env python3
"""M11-G.1B: Read-only, paginated Preprod discovery for tUSDM, Minswap V2 pools, and oracles."""
from __future__ import annotations

import argparse
import getpass
import json
import pathlib
import re
import subprocess
import time
import warnings
from typing import Any

BLOCKFROST_PREPROD_BASE = "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0"

TUSDM_POLICY = "16a55b2a349361ff88c03788f93e1e966e5d689605d044fef722ddde"
TUSDM_NAME_HEX = "0014df10745553444d"
TUSDM_UNIT = TUSDM_POLICY + TUSDM_NAME_HEX

MINSWAP_V2_POOL_SCRIPT_HASH = "d6ba9b7509eac866288ff5072d2a18205ac56f744bc82dcd808cb8fe"
MSP_POLICY = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b"
MSP_NAME_HEX = "4d5350"
MSP_UNIT = MSP_POLICY + MSP_NAME_HEX

ADDR_TEST_RE = re.compile(r"addr_test1[a-z0-9]+")
HEX64_RE = re.compile(r"[a-f0-9]{64}")

CHARLI3_PREPROD_FEEDS: list[dict[str, Any]] = [
    {
        "source": "charli3-legacy",
        "label": "ADA-CHARLI3 legacy",
        "policy": "5e4a2431a465a00dc5d8181aaff63959bb235d97013e7acb50b55bc4",
        "name_hex": "4f7261636c6546656564",
        "address": "addr_test1wr64gtafm8rpkndue4ck2nx95u4flhwf643l2qmg9emjajg2ww0nj",
        "max_age_ms": 1_800_000,
    },
    {
        "source": "charli3-legacy",
        "label": "ADA-USD legacy",
        "policy": "1116903479e7320b8e4592207aaebf627898267fcd80e2d9646cbf07",
        "name_hex": "4f7261636c6546656564",
        "address": "addr_test1wzn5ee2qaqvly3hx7e0nk3vhm240n5muq3plhjcnvx9ppjgf62u6a",
        "max_age_ms": 1_800_000,
    },
    {
        "source": "charli3-legacy",
        "label": "SHEN-USD legacy",
        "policy": "2b556df9f37c04ef31b8f7f581c4e48174adcf5041e8e52497d81556",
        "name_hex": "4f7261636c6546656564",
        "address": "addr_test1wqlcn3pks3xdptxjw9pqrqtcx6ev694sstsruw3phd57ttg0lh0zq",
        "max_age_ms": 1_800_000,
    },
    {
        "source": "charli3-legacy",
        "label": "USDM-USD legacy",
        "policy": "424f268a65632944ddfe17967208178082058cbe9044f53aee28697d",
        "name_hex": "4f7261636c6546656564",
        "address": "addr_test1wr0q3fr83cr0zv4gfdvzcquqzy242hgmvt7ey2d938rtwugyc76x9",
        "max_age_ms": 3_600_000,
    },
    {
        "source": "charli3-odv",
        "label": "ADA-USD ODV",
        "policy": "886dcb2363e160c944e63cf544ce6f6265b22ef7c4e2478dd975078e",
        "name_hex": "43334153",
        "address": "addr_test1wq3pacs7jcrlwehpuy3ryj8kwvsqzjp9z6dpmx8txnr0vkq6vqeuu",
        "max_age_ms": 1_800_000,
    },
    {
        "source": "charli3-odv",
        "label": "USDM-ADA ODV",
        "policy": "fcc738fa9ae006bc8de82385ff3457a2817ccc4eaa5ce53a61334674",
        "name_hex": "43334153",
        "address": "addr_test1wq3pacs7jcrlwehpuy3ryj8kwvsqzjp9z6dpmx8txnr0vkq6vqeuu",
        "max_age_ms": 3_600_000,
    },
]

_BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def _bech32_polymod(values: list[int]) -> int:
    gen = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk


def _bech32_hrp_expand(hrp: str) -> list[int]:
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]


def decode_bech32_payment_credential(address: str) -> dict[str, Any] | None:
    """Decode a Cardano Bech32 address and extract payment credential metadata."""
    if not ADDR_TEST_RE.fullmatch(address):
        return None
    pos = address.rfind("1")
    if pos < 1 or pos + 7 > len(address):
        return None
    hrp = address[:pos]
    data_part = address[pos + 1 :]
    data: list[int] = []
    for ch in data_part:
        idx = _BECH32_CHARSET.find(ch)
        if idx < 0:
            return None
        data.append(idx)
    if _bech32_polymod(_bech32_hrp_expand(hrp) + data) != 1:
        return None
    payload_5bit = data[:-6]
    acc = 0
    bits = 0
    raw = bytearray()
    for val in payload_5bit:
        acc = (acc << 5) | val
        bits += 5
        while bits >= 8:
            bits -= 8
            raw.append((acc >> bits) & 0xFF)
    if bits >= 5 or ((acc << (8 - bits)) & 0xFF) != 0:
        return None
    if len(raw) < 29:
        return None
    header = raw[0]
    addr_type = (header >> 4) & 0x0F
    network_id = header & 0x0F
    is_script = addr_type in (1, 3, 5, 7)
    payment_hash_hex = bytes(raw[1:29]).hex()
    return {
        "hrp": hrp,
        "network_id": network_id,
        "address_type": addr_type,
        "is_script_payment": is_script,
        "payment_hash_hex": payment_hash_hex,
    }


def read_demeter_key() -> str:
    """Prompt for Demeter Blockfrost API key via TTY without echoing."""
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            key = getpass.getpass("Demeter Blockfrost key: ")
        except getpass.GetPassWarning:
            raise SystemExit("TTY_REQUIRED") from None
    if not re.fullmatch(r"[!-~]+", key):
        raise SystemExit("KEY_FORMAT")
    return key


class BlockfrostCurlClient:
    """Fail-closed read-only Blockfrost client using native curl and stdin header auth."""

    def __init__(self, key: str, base_url: str = BLOCKFROST_PREPROD_BASE, emit_jsonl: bool = True) -> None:
        self._key = key
        self._base_url = base_url.rstrip("/")
        self._emit_jsonl = emit_jsonl

    def get(self, path: str) -> Any:
        time.sleep(1.1)
        url = self._base_url + path
        try:
            result = subprocess.run(
                [
                    "curl",
                    "-q",
                    "--silent",
                    "--proto",
                    "=https",
                    "--request",
                    "GET",
                    "--max-time",
                    "20",
                    "--max-redirs",
                    "0",
                    "--retry",
                    "0",
                    "--header",
                    "@-",
                    "--write-out",
                    r"\n%{http_code}",
                    "--url",
                    url,
                ],
                input=("dmtr-api-key: " + self._key + "\n").encode("ascii"),
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                timeout=22,
                env={"PATH": "/usr/bin:/bin"},
                shell=False,
            )
        except (OSError, subprocess.SubprocessError):
            raise SystemExit("TRANSPORT_FAILED") from None
        if result.returncode:
            raise SystemExit(f"TRANSPORT_CURL_{result.returncode}")
        body, sep, status = result.stdout.rpartition(b"\n")
        if not sep or not re.fullmatch(rb"[1-5][0-9]{2}", status):
            raise SystemExit("TRANSPORT_STATUS")
        if status == b"404":
            data = None
        elif status != b"200":
            raise SystemExit("HTTP_" + status.decode("ascii"))
        else:
            try:
                data = json.loads(body)
            except (ValueError, RecursionError):
                raise SystemExit("READ_BLOCKED") from None
        line = json.dumps([path, data])
        if self._key in line or json.dumps(self._key)[1:-1] in line:
            raise SystemExit("RESPONSE_BLOCKED")
        if self._emit_jsonl:
            print(line, flush=True)
        return data


def paginate_get(
    client: BlockfrostCurlClient,
    base_path: str,
    count: int = 100,
    max_pages: int = 50,
    order: str | None = None,
) -> dict[str, Any]:
    """Paginate a Blockfrost list endpoint completely up to explicit max_pages bound."""
    if count < 1 or count > 100 or max_pages < 1:
        raise ValueError("Invalid pagination bounds")
    items: list[Any] = []
    pages_fetched = 0
    truncated = False
    sep = "&" if "?" in base_path else "?"
    for page in range(1, max_pages + 1):
        query = f"{base_path}{sep}count={count}&page={page}"
        if order:
            query += f"&order={order}"
        rows = client.get(query)
        pages_fetched += 1
        if not rows:
            break
        if not isinstance(rows, list):
            raise SystemExit("READ_BLOCKED")
        items.extend(rows)
        if len(rows) < count:
            break
        if page == max_pages:
            truncated = True
    return {
        "items": items,
        "pages_fetched": pages_fetched,
        "truncated": truncated,
    }


def verify_genesis_and_tip(client: BlockfrostCurlClient) -> dict[str, Any]:
    genesis = client.get("/genesis")
    if (genesis or {}).get("network_magic") != 1:
        raise SystemExit("NETWORK_BLOCKED")
    block = client.get("/blocks/latest")
    if not block or not isinstance(block.get("time"), int):
        raise SystemExit("TIP_BLOCKED")
    if not 0 <= time.time() - block["time"] <= 300:
        raise SystemExit("TIP_BLOCKED")
    return block


def _parse_plutus_asset(node: Any) -> str | None:
    if not isinstance(node, dict) or node.get("constructor") != 0:
        return None
    fields = node.get("fields")
    if not isinstance(fields, list) or len(fields) != 2:
        return None
    pol = fields[0].get("bytes") if isinstance(fields[0], dict) else None
    name = fields[1].get("bytes") if isinstance(fields[1], dict) else None
    if not isinstance(pol, str) or not isinstance(name, str):
        return None
    if pol == "" and name == "":
        return "lovelace"
    return pol + name


def _parse_plutus_int(node: Any) -> int | None:
    if isinstance(node, dict) and isinstance(node.get("int"), int) and not isinstance(node.get("int"), bool):
        return node["int"]
    return None


def _parse_minswap_fee_field(node: Any) -> list[int] | None:
    val = _parse_plutus_int(node)
    if val is not None:
        return [val]
    if isinstance(node, dict) and isinstance(node.get("fields"), list):
        nums = [_parse_plutus_int(f) for f in node["fields"]]
        if nums and all(n is not None for n in nums):
            return [int(n) for n in nums if n is not None]
    return None


def validate_minswap_pool_utxo(
    client: BlockfrostCurlClient,
    address: str,
    utxo: dict[str, Any],
    tip_time: int,
) -> dict[str, Any]:
    """Validate a candidate Minswap V2 pool UTxO containing tUSDM and MSP."""
    reasons: list[str] = []
    tx_hash = utxo.get("tx_hash") or ""
    output_index = utxo.get("output_index")
    pool_ref = f"{tx_hash}#{output_index}"

    cred = decode_bech32_payment_credential(address)
    if not cred or not cred["is_script_payment"] or cred["payment_hash_hex"] != MINSWAP_V2_POOL_SCRIPT_HASH:
        reasons.append("POOL_SCRIPT_HASH_MISMATCH")

    amounts: dict[str, int] = {}
    for entry in utxo.get("amount") or []:
        unit = entry.get("unit")
        qty_raw = entry.get("quantity")
        try:
            qty = int(qty_raw)
        except (TypeError, ValueError):
            reasons.append("INVALID_UTXO_AMOUNT")
            qty = 0
        if isinstance(unit, str):
            amounts[unit] = amounts.get(unit, 0) + qty

    tusdm_utxo_qty = amounts.get(TUSDM_UNIT, 0)
    msp_utxo_qty = amounts.get(MSP_UNIT, 0)
    if tusdm_utxo_qty <= 0:
        reasons.append("MISSING_TUSDM_IN_UTXO")
    if msp_utxo_qty != 1:
        reasons.append("INVALID_MSP_AUTH_COUNT")

    data_hash = utxo.get("data_hash") or ""
    if not utxo.get("inline_datum") or not HEX64_RE.fullmatch(data_hash):
        reasons.append("MISSING_INLINE_DATUM")
        datum_doc = None
    else:
        datum_doc = client.get("/scripts/datum/" + data_hash)

    parsed_datum: dict[str, Any] | None = None
    json_val = (datum_doc or {}).get("json_value") if isinstance(datum_doc, dict) else None
    if not isinstance(json_val, dict) or json_val.get("constructor") != 0:
        reasons.append("INVALID_DATUM_CONSTRUCTOR")
    else:
        fields = json_val.get("fields")
        if not isinstance(fields, list) or len(fields) < 10:
            reasons.append("INVALID_DATUM_FIELDS")
        else:
            asset_a = _parse_plutus_asset(fields[1])
            asset_b = _parse_plutus_asset(fields[2])
            total_liquidity = _parse_plutus_int(fields[3])
            reserve_a = _parse_plutus_int(fields[4])
            reserve_b = _parse_plutus_int(fields[5])
            fee_a = _parse_minswap_fee_field(fields[6])
            fee_b = _parse_minswap_fee_field(fields[7])
            fee_sharing = fields[8]
            dynamic_fee_node = fields[9]

            if not asset_a or not asset_b or asset_a == asset_b:
                reasons.append("INVALID_POOL_ASSETS")
            elif TUSDM_UNIT not in (asset_a, asset_b):
                reasons.append("TUSDM_NOT_IN_DATUM_PAIR")
            elif MSP_UNIT in (asset_a, asset_b):
                reasons.append("MSP_IN_DATUM_PAIR")

            if total_liquidity is None or total_liquidity <= 0:
                reasons.append("INVALID_LP_TOTAL_LIQUIDITY")

            if reserve_a is None or reserve_a <= 0 or reserve_b is None or reserve_b <= 0:
                reasons.append("NON_POSITIVE_RESERVES")
            elif asset_a and asset_b:
                if amounts.get(asset_a, 0) < reserve_a or amounts.get(asset_b, 0) < reserve_b:
                    reasons.append("RESERVE_UTXO_MISMATCH")

            if fee_a is None or fee_b is None or any(f < 0 or f >= 10000 for f in fee_a + fee_b):
                reasons.append("INVALID_FEE_NUMERATOR")

            dynamic_fee_enabled = None
            if isinstance(dynamic_fee_node, dict) and dynamic_fee_node.get("constructor") in (0, 1):
                dynamic_fee_enabled = dynamic_fee_node["constructor"] == 1
                if dynamic_fee_enabled:
                    reasons.append("DYNAMIC_FEE_REQUIRES_RECONSTRUCTION")
            else:
                reasons.append("INVALID_DYNAMIC_FEE_FLAG")

            parsed_datum = {
                "asset_a": asset_a,
                "asset_b": asset_b,
                "tusdm_side": "A" if asset_a == TUSDM_UNIT else ("B" if asset_b == TUSDM_UNIT else None),
                "total_liquidity": total_liquidity,
                "reserve_a": reserve_a,
                "reserve_b": reserve_b,
                "utxo_reserve_a": amounts.get(asset_a, 0) if asset_a else 0,
                "utxo_reserve_b": amounts.get(asset_b, 0) if asset_b else 0,
                "fee_a": fee_a,
                "fee_b": fee_b,
                "fee_sharing": fee_sharing,
                "dynamic_fee_enabled": dynamic_fee_enabled,
                "extra_units": sorted(u for u in amounts if u not in {asset_a, asset_b, MSP_UNIT, "lovelace"}),
            }

    block_hash = utxo.get("block") or ""
    block_info: dict[str, Any] | None = None
    if not HEX64_RE.fullmatch(block_hash):
        reasons.append("MISSING_BLOCK_HASH")
    else:
        blk = client.get("/blocks/" + block_hash)
        b_time = blk.get("time") if isinstance(blk, dict) else None
        if not isinstance(b_time, int) or b_time <= 0 or b_time > tip_time:
            reasons.append("INVALID_BLOCK_TIMESTAMP")
        else:
            block_info = {
                "hash": block_hash,
                "height": blk.get("height"),
                "slot": blk.get("slot"),
                "time": b_time,
                "age_seconds": tip_time - b_time,
            }

    return {
        "pool_ref": pool_ref,
        "address": address,
        "tusdm_utxo_qty": tusdm_utxo_qty,
        "msp_utxo_qty": msp_utxo_qty,
        "datum": parsed_datum,
        "block": block_info,
        "status": "PASS" if not reasons else "BLOCKED",
        "reasons": reasons,
    }


def _extract_charli3_price_map(json_val: Any) -> dict[int, int] | None:
    """Extract {0: price, 1: created_ms, 2: expiry_ms} from Charli3 GenericData(0) -> PriceData."""
    if not isinstance(json_val, dict) or json_val.get("constructor") != 0:
        return None
    fields = json_val.get("fields")
    if not isinstance(fields, list) or not fields:
        return None
    candidate = fields[0]
    if isinstance(candidate, dict) and candidate.get("constructor") == 2 and isinstance(candidate.get("fields"), list) and candidate["fields"]:
        candidate = candidate["fields"][0]
    if not isinstance(candidate, dict) or not isinstance(candidate.get("map"), list):
        return None
    out: dict[int, int] = {}
    for entry in candidate["map"]:
        if not isinstance(entry, dict):
            return None
        k = _parse_plutus_int(entry.get("k"))
        v = _parse_plutus_int(entry.get("v"))
        if k is None or v is None:
            return None
        out[k] = v
    if not {0, 1, 2}.issubset(out.keys()):
        return None
    return out


def inspect_charli3_feed(
    client: BlockfrostCurlClient,
    feed: dict[str, Any],
    tip_time: int,
) -> dict[str, Any]:
    """Inspect a single authenticated Charli3 Preprod feed with pagination and freshness checks."""
    address = feed["address"]
    if not ADDR_TEST_RE.fullmatch(address):
        raise SystemExit("ADDRESS_BLOCKED")
    unit = feed["policy"] + feed["name_hex"]
    utxo_page = paginate_get(client, f"/addresses/{address}/utxos/{unit}", count=100, max_pages=10, order="desc")
    rows = utxo_page["items"]
    if utxo_page["truncated"]:
        return {
            "source": feed["source"],
            "label": feed["label"],
            "unit": unit,
            "address": address,
            "status": "BLOCKED",
            "reasons": ["ORACLE_UTXOS_TRUNCATED"],
            "observation": None,
        }
    if not rows:
        return {
            "source": feed["source"],
            "label": feed["label"],
            "unit": unit,
            "address": address,
            "status": "BLOCKED",
            "reasons": ["ORACLE_NO_UTXO"],
            "observation": None,
        }

    now_ms = tip_time * 1000
    max_age_ms = int(feed["max_age_ms"])
    candidates: list[dict[str, Any]] = []
    rejection_reasons: list[str] = []

    for u in rows:
        data_hash = u.get("data_hash") or ""
        if not u.get("inline_datum") or not HEX64_RE.fullmatch(data_hash):
            rejection_reasons.append("ORACLE_MISSING_INLINE_DATUM")
            continue
        datum_doc = client.get("/scripts/datum/" + data_hash)
        price_map = _extract_charli3_price_map((datum_doc or {}).get("json_value") if isinstance(datum_doc, dict) else None)
        if not price_map:
            rejection_reasons.append("ORACLE_EMPTY_OR_INVALID_DATUM")
            continue

        block_hash = u.get("block") or ""
        block_time = None
        if HEX64_RE.fullmatch(block_hash):
            blk = client.get("/blocks/" + block_hash)
            block_time = blk.get("time") if isinstance(blk, dict) else None

        price = price_map[0]
        created_ms = price_map[1]
        expiry_ms = price_map[2]
        local_reasons: list[str] = []
        if price <= 0:
            local_reasons.append("ORACLE_NON_POSITIVE_PRICE")
        if created_ms > now_ms:
            local_reasons.append("ORACLE_FUTURE_TIMESTAMP")
        if expiry_ms <= now_ms:
            local_reasons.append("ORACLE_EXPIRED")
        if now_ms - created_ms > max_age_ms:
            local_reasons.append("ORACLE_STALE")
        if not isinstance(block_time, int) or block_time <= 0 or block_time > tip_time:
            local_reasons.append("ORACLE_INVALID_BLOCK_TIMESTAMP")

        obs = {
            "tx_hash": u.get("tx_hash"),
            "output_index": u.get("output_index"),
            "price_raw": price,
            "created_ms": created_ms,
            "expiry_ms": expiry_ms,
            "age_ms": now_ms - created_ms,
            "block_hash": block_hash,
            "block_time": block_time,
        }
        if not local_reasons:
            candidates.append(obs)
        else:
            rejection_reasons.extend(local_reasons)

    if not candidates:
        dedup_reasons = list(dict.fromkeys(rejection_reasons or ["ORACLE_NO_VALID_OBSERVATION"]))
        return {
            "source": feed["source"],
            "label": feed["label"],
            "unit": unit,
            "address": address,
            "status": "BLOCKED",
            "reasons": dedup_reasons,
            "observation": None,
        }

    # Resolve latest valid observation by created_ms
    candidates.sort(key=lambda o: o["created_ms"], reverse=True)
    if len(candidates) > 1 and candidates[0]["created_ms"] == candidates[1]["created_ms"] and candidates[0]["price_raw"] != candidates[1]["price_raw"]:
        return {
            "source": feed["source"],
            "label": feed["label"],
            "unit": unit,
            "address": address,
            "status": "BLOCKED",
            "reasons": ["ORACLE_AMBIGUOUS_OBSERVATION"],
            "observation": None,
        }

    return {
        "source": feed["source"],
        "label": feed["label"],
        "unit": unit,
        "address": address,
        "status": "PASS",
        "reasons": [],
        "observation": candidates[0],
    }


def run_discovery(client: BlockfrostCurlClient, max_holder_pages: int = 50, max_utxo_pages: int = 20) -> dict[str, Any]:
    """Execute full paginated read-only Preprod discovery for tUSDM, Minswap V2 pools, and oracles."""
    tip_start = verify_genesis_and_tip(client)
    tip_time = tip_start["time"]

    # 1. Exact tUSDM asset info + full paginated holder discovery
    asset_info = client.get("/assets/" + TUSDM_UNIT)
    holder_page = paginate_get(client, f"/assets/{TUSDM_UNIT}/addresses", count=100, max_pages=max_holder_pages)

    seen_addrs: set[str] = set()
    tusdm_holders: list[str] = []
    minswap_candidate_addrs: list[str] = []
    for row in holder_page["items"]:
        addr = row.get("address") if isinstance(row, dict) else None
        if not isinstance(addr, str) or addr in seen_addrs:
            continue
        if not ADDR_TEST_RE.fullmatch(addr):
            raise SystemExit("ADDRESS_BLOCKED")
        seen_addrs.add(addr)
        tusdm_holders.append(addr)
        cred = decode_bech32_payment_credential(addr)
        if cred and cred["is_script_payment"] and cred["payment_hash_hex"] == MINSWAP_V2_POOL_SCRIPT_HASH:
            minswap_candidate_addrs.append(addr)

    tusdm_reasons: list[str] = []
    if asset_info is None:
        tusdm_reasons.append("TUSDM_ASSET_NOT_FOUND")
    if holder_page["truncated"]:
        tusdm_reasons.append("TUSDM_HOLDERS_TRUNCATED")

    # 2. Minswap V2 pool UTxO discovery & validation (exact tUSDM + official MSP)
    pool_results: list[dict[str, Any]] = []
    pool_pagination_truncated = False
    for addr in minswap_candidate_addrs:
        utxo_page = paginate_get(
            client,
            f"/addresses/{addr}/utxos/{TUSDM_UNIT}",
            count=100,
            max_pages=max_utxo_pages,
            order="desc",
        )
        if utxo_page["truncated"]:
            pool_pagination_truncated = True
        for u in utxo_page["items"]:
            amounts = {e.get("unit"): e.get("quantity") for e in (u.get("amount") or []) if isinstance(e, dict)}
            if TUSDM_UNIT in amounts and MSP_UNIT in amounts:
                pool_results.append(validate_minswap_pool_utxo(client, addr, u, tip_time))

    # 3. Alternative authenticated Preprod oracle sources
    oracle_results: list[dict[str, Any]] = [
        {
            "source": "orcfax",
            "label": "Orcfax Preprod",
            "unit": None,
            "address": None,
            "status": "BLOCKED",
            "reasons": ["ORCFAC_PREPROD_UNDEPLOYED"],
            "observation": None,
        }
    ]
    for feed in CHARLI3_PREPROD_FEEDS:
        oracle_results.append(inspect_charli3_feed(client, feed, tip_time))

    tip_end = verify_genesis_and_tip(client)

    passing_pools = [p for p in pool_results if p["status"] == "PASS"]
    passing_oracles = [o for o in oracle_results if o["status"] == "PASS"]

    pool_block_reasons = list(tusdm_reasons)
    if pool_pagination_truncated:
        pool_block_reasons.append("MINSWAP_POOL_UTXOS_TRUNCATED")
    if not passing_pools:
        pool_block_reasons.append("NO_VALID_TUSDM_MINSWAP_POOL")
    tusdm_pool_status = "PASS" if (not tusdm_reasons and not pool_pagination_truncated and passing_pools) else "BLOCKED"

    oracle_status = "PASS" if passing_oracles else "BLOCKED"
    oracle_block_reasons = [] if passing_oracles else ["NO_FRESH_AUTHENTICATED_PREPROD_ORACLE"]

    overall_reasons = list(dict.fromkeys(pool_block_reasons + oracle_block_reasons))
    overall_status = "PASS" if (tusdm_pool_status == "PASS" and oracle_status == "PASS") else "BLOCKED"

    return {
        "mission": "M11-G.1B",
        "network": "preprod",
        "network_magic": 1,
        "tip_start": {"hash": tip_start.get("hash"), "height": tip_start.get("height"), "time": tip_start.get("time")},
        "tip_end": {"hash": tip_end.get("hash"), "height": tip_end.get("height"), "time": tip_end.get("time")},
        "tusdm_discovery": {
            "unit": TUSDM_UNIT,
            "asset_found": asset_info is not None,
            "holder_pages_fetched": holder_page["pages_fetched"],
            "holder_count": len(tusdm_holders),
            "truncated": holder_page["truncated"],
            "minswap_candidate_addresses": minswap_candidate_addrs,
            "status": "PASS" if not tusdm_reasons else "BLOCKED",
            "reasons": tusdm_reasons,
        },
        "minswap_pools": pool_results,
        "oracles": oracle_results,
        "verdict": {
            "tusdm_pool_status": tusdm_pool_status,
            "oracle_status": oracle_status,
            "overall_status": overall_status,
            "reasons": overall_reasons,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="M11-G.1B read-only Preprod tUSDM/Minswap/Oracle discovery")
    parser.add_argument("--out", help="Optional path to write structured JSON verdict report")
    parser.add_argument("--max-holder-pages", type=int, default=50)
    parser.add_argument("--max-utxo-pages", type=int, default=20)
    args = parser.parse_args(argv)

    key = read_demeter_key()
    client = BlockfrostCurlClient(key, emit_jsonl=True)
    report = run_discovery(client, max_holder_pages=args.max_holder_pages, max_utxo_pages=args.max_utxo_pages)
    if args.out:
        pathlib.Path(args.out).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    else:
        print(json.dumps({"verdict": report["verdict"]}, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
