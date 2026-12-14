"""Offline regression tests for M11-G.1B paginated tUSDM, Minswap V2 pool, and oracle discovery."""
import io
import json
import subprocess
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import m11_preprod_discovery as disc

KEY = "offline-only-test-key"
BLOCK_HASH = "a" * 64
DATUM_HASH_POOL = "b" * 64
DATUM_HASH_ORACLE = "c" * 64
TX_HASH = "d" * 64

CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


def _bech32_encode(hrp: str, payload: bytes) -> str:
    acc = 0
    bits = 0
    ret = []
    for value in payload:
        acc = (acc << 8) | value
        bits += 8
        while bits >= 5:
            bits -= 5
            ret.append((acc >> bits) & 31)
    if bits:
        ret.append((acc << (5 - bits)) & 31)
    polymod = disc._bech32_polymod(disc._bech32_hrp_expand(hrp) + ret + [0, 0, 0, 0, 0, 0]) ^ 1
    checksum = [(polymod >> 5 * (5 - i)) & 31 for i in range(6)]
    return hrp + "1" + "".join(CHARSET[d] for d in (ret + checksum))


MINSWAP_POOL_ADDR = _bech32_encode(
    "addr_test",
    bytes([0x70]) + bytes.fromhex(disc.MINSWAP_V2_POOL_SCRIPT_HASH),
)
OTHER_SCRIPT_ADDR = _bech32_encode("addr_test", bytes([0x70]) + bytes([0x11] * 28))
KEY_WALLET_ADDR = _bech32_encode("addr_test", bytes([0x60]) + bytes([0x22] * 28))


def reply(obj=None, status=b"200", code=0):
    body = b"" if obj is None else json.dumps(obj).encode("utf-8")
    return subprocess.CompletedProcess([], code, body + b"\n" + status)


def make_pool_datum(
    reserve_a=1_000_000_000,
    reserve_b=500_000_000,
    total_liq=707_106_781,
    fee_a=30,
    fee_b=30,
    dynamic_fee=0,
):
    return {
        "json_value": {
            "constructor": 0,
            "fields": [
                {"constructor": 1, "fields": []},
                {"constructor": 0, "fields": [{"bytes": ""}, {"bytes": ""}]},
                {"constructor": 0, "fields": [{"bytes": disc.TUSDM_POLICY}, {"bytes": disc.TUSDM_NAME_HEX}]},
                {"int": total_liq},
                {"int": reserve_a},
                {"int": reserve_b},
                {"int": fee_a},
                {"int": fee_b},
                {"constructor": 1, "fields": []},
                {"constructor": dynamic_fee, "fields": []},
            ],
        }
    }


def make_charli3_datum(price=1_000_000, created_ms=490_000, expiry_ms=560_000):
    return {
        "json_value": {
            "constructor": 0,
            "fields": [
                {
                    "constructor": 2,
                    "fields": [
                        {
                            "map": [
                                {"k": {"int": 0}, "v": {"int": price}},
                                {"k": {"int": 1}, "v": {"int": created_ms}},
                                {"k": {"int": 2}, "v": {"int": expiry_ms}},
                            ]
                        }
                    ],
                }
            ],
        }
    }


class TestM11G1BDiscovery(unittest.TestCase):
    def _run_with_router(self, router, max_holder_pages=50, max_utxo_pages=20):
        seen_urls = []

        def fake_run(args, **kwargs):
            self.assertEqual(args[:2], ["curl", "-q"])
            self.assertFalse(kwargs["shell"])
            self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
            self.assertEqual(kwargs["input"], f"dmtr-api-key: {KEY}\n".encode())
            url = args[-1]
            path = url.replace(disc.BLOCKFROST_PREPROD_BASE, "")
            seen_urls.append(path)
            return router(path)

        output = io.StringIO()
        with patch("time.time", return_value=500), patch("time.sleep") as sleep, patch(
            "subprocess.run", side_effect=fake_run
        ), redirect_stdout(output):
            client = disc.BlockfrostCurlClient(KEY, emit_jsonl=True)
            report = disc.run_discovery(
                client, max_holder_pages=max_holder_pages, max_utxo_pages=max_utxo_pages
            )
        self.assertNotIn(KEY, output.getvalue())
        self.assertEqual(sleep.call_count, len(seen_urls))
        return report, seen_urls

    def test_paginated_tusdm_over_100_and_pass_verdict(self):
        page1 = [{"address": KEY_WALLET_ADDR, "quantity": "100"} for _ in range(99)] + [
            {"address": OTHER_SCRIPT_ADDR, "quantity": "200"}
        ]
        page2 = [{"address": KEY_WALLET_ADDR, "quantity": "50"} for _ in range(24)] + [
            {"address": MINSWAP_POOL_ADDR, "quantity": "500000000"}
        ]
        pool_utxo = {
            "tx_hash": TX_HASH,
            "output_index": 0,
            "inline_datum": "d8799f",
            "data_hash": DATUM_HASH_POOL,
            "block": BLOCK_HASH,
            "amount": [
                {"unit": "lovelace", "quantity": "1002000000"},
                {"unit": disc.TUSDM_UNIT, "quantity": "500000000"},
                {"unit": disc.MSP_UNIT, "quantity": "1"},
            ],
        }
        usdm_feed = disc.CHARLI3_PREPROD_FEEDS[3]
        usdm_unit = usdm_feed["policy"] + usdm_feed["name_hex"]

        def router(path):
            if path == "/genesis":
                return reply({"network_magic": 1})
            if path == "/blocks/latest":
                return reply({"hash": BLOCK_HASH, "height": 100, "time": 499})
            if path == f"/assets/{disc.TUSDM_UNIT}":
                return reply({"asset": disc.TUSDM_UNIT, "quantity": "1000000000"})
            if path == f"/assets/{disc.TUSDM_UNIT}/addresses?count=100&page=1":
                return reply(page1)
            if path == f"/assets/{disc.TUSDM_UNIT}/addresses?count=100&page=2":
                return reply(page2)
            if path == f"/addresses/{MINSWAP_POOL_ADDR}/utxos/{disc.TUSDM_UNIT}?count=100&page=1&order=desc":
                return reply([pool_utxo])
            if path == f"/scripts/datum/{DATUM_HASH_POOL}":
                return reply(make_pool_datum())
            if path == f"/blocks/{BLOCK_HASH}":
                return reply({"hash": BLOCK_HASH, "height": 99, "slot": 9900, "time": 495})
            if path == f"/addresses/{usdm_feed['address']}/utxos/{usdm_unit}?count=100&page=1&order=desc":
                return reply(
                    [
                        {
                            "tx_hash": TX_HASH,
                            "output_index": 1,
                            "inline_datum": "d8799f",
                            "data_hash": DATUM_HASH_ORACLE,
                            "block": BLOCK_HASH,
                        }
                    ]
                )
            if path == f"/scripts/datum/{DATUM_HASH_ORACLE}":
                return reply(make_charli3_datum(price=1_000_000, created_ms=490_000, expiry_ms=600_000))
            if "/utxos/" in path:
                return reply([])
            raise AssertionError(f"Unexpected path: {path}")

        report, seen_urls = self._run_with_router(router)
        self.assertIn(f"/assets/{disc.TUSDM_UNIT}/addresses?count=100&page=2", seen_urls)
        self.assertEqual(report["tusdm_discovery"]["holder_pages_fetched"], 2)
        self.assertFalse(report["tusdm_discovery"]["truncated"])
        self.assertEqual(report["tusdm_discovery"]["minswap_candidate_addresses"], [MINSWAP_POOL_ADDR])
        self.assertEqual(len(report["minswap_pools"]), 1)
        self.assertEqual(report["minswap_pools"][0]["status"], "PASS")
        self.assertEqual(report["verdict"]["tusdm_pool_status"], "PASS")
        self.assertEqual(report["verdict"]["oracle_status"], "PASS")
        self.assertEqual(report["verdict"]["overall_status"], "PASS")
        orcfax = [o for o in report["oracles"] if o["source"] == "orcfax"][0]
        self.assertEqual(orcfax["status"], "BLOCKED")
        self.assertIn("ORCFAC_PREPROD_UNDEPLOYED", orcfax["reasons"])

    def test_pagination_truncation_blocks_discovery(self):
        full_page = [{"address": KEY_WALLET_ADDR, "quantity": "10"} for _ in range(100)]

        def router(path):
            if path == "/genesis":
                return reply({"network_magic": 1})
            if path == "/blocks/latest":
                return reply({"hash": BLOCK_HASH, "height": 100, "time": 499})
            if path == f"/assets/{disc.TUSDM_UNIT}":
                return reply({"asset": disc.TUSDM_UNIT})
            if path.startswith(f"/assets/{disc.TUSDM_UNIT}/addresses"):
                return reply(full_page)
            if "/utxos/" in path:
                return reply([])
            raise AssertionError(f"Unexpected path: {path}")

        report, _ = self._run_with_router(router, max_holder_pages=1)
        self.assertTrue(report["tusdm_discovery"]["truncated"])
        self.assertEqual(report["tusdm_discovery"]["status"], "BLOCKED")
        self.assertEqual(report["verdict"]["overall_status"], "BLOCKED")
        self.assertIn("TUSDM_HOLDERS_TRUNCATED", report["verdict"]["reasons"])

    def test_pool_validation_rejects_bad_msp_reserves_lp_fees_and_timestamp(self):
        client = disc.BlockfrostCurlClient(KEY, emit_jsonl=False)
        bad_utxo = {
            "tx_hash": TX_HASH,
            "output_index": 2,
            "inline_datum": "d8799f",
            "data_hash": DATUM_HASH_POOL,
            "block": BLOCK_HASH,
            "amount": [
                {"unit": "lovelace", "quantity": "500000000"},
                {"unit": disc.TUSDM_UNIT, "quantity": "100"},
                {"unit": disc.MSP_UNIT, "quantity": "2"},
            ],
        }

        def fake_get(path):
            if path == f"/scripts/datum/{DATUM_HASH_POOL}":
                return make_pool_datum(
                    reserve_a=1_000_000_000,
                    reserve_b=500,
                    total_liq=0,
                    fee_a=10000,
                    dynamic_fee=1,
                )
            if path == f"/blocks/{BLOCK_HASH}":
                return {"hash": BLOCK_HASH, "time": 999}  # future relative to tip_time=500
            raise AssertionError(path)

        with patch.object(client, "get", side_effect=fake_get):
            res = disc.validate_minswap_pool_utxo(client, OTHER_SCRIPT_ADDR, bad_utxo, tip_time=500)

        self.assertEqual(res["status"], "BLOCKED")
        for expected in (
            "POOL_SCRIPT_HASH_MISMATCH",
            "INVALID_MSP_AUTH_COUNT",
            "INVALID_LP_TOTAL_LIQUIDITY",
            "RESERVE_UTXO_MISMATCH",
            "INVALID_FEE_NUMERATOR",
            "DYNAMIC_FEE_REQUIRES_RECONSTRUCTION",
            "INVALID_BLOCK_TIMESTAMP",
        ):
            self.assertIn(expected, res["reasons"])

    def test_oracle_freshness_and_rejection(self):
        client = disc.BlockfrostCurlClient(KEY, emit_jsonl=False)
        feed = disc.CHARLI3_PREPROD_FEEDS[3]  # USDM-USD legacy, max_age_ms = 3_600_000
        unit = feed["policy"] + feed["name_hex"]

        def run_case(datum_obj, block_time=495):
            def fake_get(path):
                if path == f"/addresses/{feed['address']}/utxos/{unit}?count=100&page=1&order=desc":
                    return [
                        {
                            "tx_hash": TX_HASH,
                            "output_index": 0,
                            "inline_datum": "d8799f",
                            "data_hash": DATUM_HASH_ORACLE,
                            "block": BLOCK_HASH,
                        }
                    ]
                if path == f"/scripts/datum/{DATUM_HASH_ORACLE}":
                    return datum_obj
                if path == f"/blocks/{BLOCK_HASH}":
                    return {"hash": BLOCK_HASH, "time": block_time}
                raise AssertionError(path)

            with patch.object(client, "get", side_effect=fake_get):
                return disc.inspect_charli3_feed(client, feed, tip_time=5000)

        # Fresh observation (tip_time=5000 -> now_ms=5_000_000)
        fresh = run_case(make_charli3_datum(price=1_000_000, created_ms=4_900_000, expiry_ms=5_500_000), block_time=4990)
        self.assertEqual(fresh["status"], "PASS")

        # Expired
        expired = run_case(make_charli3_datum(price=1_000_000, created_ms=4_900_000, expiry_ms=4_999_999), block_time=4990)
        self.assertEqual(expired["status"], "BLOCKED")
        self.assertIn("ORACLE_EXPIRED", expired["reasons"])

        # Stale (> 3_600_000 ms old)
        stale = run_case(make_charli3_datum(price=1_000_000, created_ms=1_000_000, expiry_ms=5_500_000), block_time=4990)
        self.assertEqual(stale["status"], "BLOCKED")
        self.assertIn("ORACLE_STALE", stale["reasons"])

        # Future timestamp
        future = run_case(make_charli3_datum(price=1_000_000, created_ms=5_100_000, expiry_ms=5_500_000), block_time=4990)
        self.assertEqual(future["status"], "BLOCKED")
        self.assertIn("ORACLE_FUTURE_TIMESTAMP", future["reasons"])

        # Non-positive price
        zero_p = run_case(make_charli3_datum(price=0, created_ms=4_900_000, expiry_ms=5_500_000), block_time=4990)
        self.assertEqual(zero_p["status"], "BLOCKED")
        self.assertIn("ORACLE_NON_POSITIVE_PRICE", zero_p["reasons"])

    def test_credential_protections(self):
        with patch("getpass.getpass", return_value="bad key with space"):
            with self.assertRaises(SystemExit) as exc:
                disc.read_demeter_key()
            self.assertEqual(exc.exception.code, "KEY_FORMAT")

        with patch("getpass.getpass", side_effect=disc.getpass.GetPassWarning("no tty")):
            with self.assertRaises(SystemExit) as exc:
                disc.read_demeter_key()
            self.assertEqual(exc.exception.code, "TTY_REQUIRED")


if __name__ == "__main__":
    unittest.main()
