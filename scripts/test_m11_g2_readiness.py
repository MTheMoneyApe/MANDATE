"""Offline regression tests for M11-G.2 Typed Market Registry and Integration Readiness."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import m11_market_readiness as mr  # noqa: E402
import m11_preprod_discovery as disc  # noqa: E402

CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
TX_HASH = "d" * 64
BLOCK_HASH = "a" * 64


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
WRONG_SCRIPT_ADDR = _bech32_encode("addr_test", bytes([0x70]) + bytes([0x11] * 28))


def make_valid_discovery_report() -> dict:
    tip_time = 1_700_000_000
    return {
        "mission": "M11-G.1B",
        "network": "preprod",
        "network_magic": 1,
        "tip_start": {"hash": BLOCK_HASH, "height": 1000, "time": tip_time - 2},
        "tip_end": {"hash": BLOCK_HASH, "height": 1001, "time": tip_time},
        "tusdm_discovery": {
            "unit": disc.TUSDM_UNIT,
            "asset_found": True,
            "holder_pages_fetched": 1,
            "holder_count": 2,
            "truncated": False,
            "minswap_candidate_addresses": [MINSWAP_POOL_ADDR],
            "status": "PASS",
            "reasons": [],
        },
        "minswap_pools": [
            {
                "pool_ref": f"{TX_HASH}#0",
                "address": MINSWAP_POOL_ADDR,
                "tusdm_utxo_qty": 500_000_000,
                "msp_utxo_qty": 1,
                "datum": {
                    "asset_a": "lovelace",
                    "asset_b": disc.TUSDM_UNIT,
                    "tusdm_side": "B",
                    "total_liquidity": 707_106_781,
                    "reserve_a": 1_000_000_000,
                    "reserve_b": 500_000_000,
                    "utxo_reserve_a": 1_002_000_000,
                    "utxo_reserve_b": 500_000_000,
                    "fee_a": [30],
                    "fee_b": [30],
                    "fee_sharing": {"constructor": 1, "fields": []},
                    "dynamic_fee_enabled": False,
                    "extra_units": [],
                },
                "block": {
                    "hash": BLOCK_HASH,
                    "height": 999,
                    "slot": 123456,
                    "time": tip_time - 30,
                    "age_seconds": 30,
                },
                "status": "PASS",
                "reasons": [],
            }
        ],
        "oracles": [
            {
                "source": "orcfax",
                "label": "Orcfax Preprod",
                "unit": None,
                "address": None,
                "status": "BLOCKED",
                "reasons": ["ORCFAC_PREPROD_UNDEPLOYED"],
                "observation": None,
            },
            {
                "source": "charli3-legacy",
                "label": "USDM-USD legacy",
                "unit": "424f268a65632944ddfe17967208178082058cbe9044f53aee28697d4f7261636c6546656564",
                "address": "addr_test1wr0q3fr83cr0zv4gfdvzcquqzy242hgmvt7ey2d938rtwugyc76x9",
                "status": "PASS",
                "reasons": [],
                "observation": {
                    "tx_hash": TX_HASH,
                    "output_index": 1,
                    "price_raw": 1_000_000,
                    "created_ms": (tip_time - 10) * 1000,
                    "expiry_ms": (tip_time + 600) * 1000,
                    "age_ms": 10_000,
                    "block_hash": BLOCK_HASH,
                    "block_time": tip_time - 10,
                },
            },
        ],
        "verdict": {
            "tusdm_pool_status": "PASS",
            "oracle_status": "PASS",
            "overall_status": "PASS",
            "reasons": [],
        },
    }


class TestM11G2MarketReadiness(unittest.TestCase):
    def test_1_valid_pool_and_fresh_oracle_verified_abi_v4_compatible_not_authorized(self):
        report = make_valid_discovery_report()
        res = mr.evaluate_market_readiness(report, provenance=mr.DataProvenance.REAL_PREPROD_DISCOVERY)

        self.assertEqual(res["vault_abi_version"], 4)
        self.assertEqual(res["registry_state"], "VERIFIED")
        self.assertEqual(res["execution_compatibility"], "VERIFIED")
        self.assertEqual(res["overall_readiness"], "VERIFIED")
        self.assertTrue(res["compatibility_matrix"]["compatible"])
        self.assertEqual(res["compatibility_matrix"]["status"], "VERIFIED")
        self.assertFalse(res["execution_authorized"])
        self.assertTrue(res["quant_engine_advisory_only"])
        self.assertFalse(res["is_synthetic"])
        self.assertEqual(res["provenance"], "REAL_PREPROD_DISCOVERY")
        self.assertEqual(res["reasons"], [])

        entry = res["registry"][0]
        self.assertEqual(entry["state"], "VERIFIED")
        self.assertFalse(entry["execution_authorized"])
        self.assertEqual(len(entry["evidence_hash"]), 64)
        self.assertTrue(entry["freshness"]["is_fresh"])
        self.assertEqual(entry["pool_identity"]["script_hash"], disc.MINSWAP_V2_POOL_SCRIPT_HASH)

        pending = {item["component"]: item for item in res["pending_requirements"]}
        self.assertEqual(set(pending.keys()), {"batcher", "escrow", "settlement", "recovery", "oracle"})
        for comp, item in pending.items():
            self.assertEqual(item["status"], "IMPLEMENTED", f"{comp} should be IMPLEMENTED in ABI v4")

    def test_2_zero_liquidity_pool_blocked(self):
        report = make_valid_discovery_report()
        report["minswap_pools"][0]["datum"]["total_liquidity"] = 0
        report["minswap_pools"][0]["datum"]["reserve_a"] = 0
        res = mr.evaluate_market_readiness(report)

        self.assertEqual(res["registry_state"], "BLOCKED")
        self.assertEqual(res["overall_readiness"], "BLOCKED")
        self.assertFalse(res["compatibility_matrix"]["compatible"])
        self.assertFalse(res["execution_authorized"])
        reasons = res["registry"][0]["reasons"]
        self.assertIn("ZERO_OR_NON_POSITIVE_LIQUIDITY", reasons)
        self.assertIn("ZERO_OR_NON_POSITIVE_RESERVES", reasons)

    def test_3_stale_oracle_blocked(self):
        report = make_valid_discovery_report()
        tip_time = report["tip_end"]["time"]
        report["oracles"][1]["observation"]["created_ms"] = (tip_time - 4000) * 1000
        res = mr.evaluate_market_readiness(report, max_oracle_age_ms=1_800_000)

        self.assertEqual(res["registry_state"], "BLOCKED")
        self.assertEqual(res["overall_readiness"], "BLOCKED")
        self.assertFalse(res["compatibility_matrix"]["compatible"])
        self.assertFalse(res["execution_authorized"])
        self.assertIn("ORACLE_STALE", res["registry"][0]["reasons"])
        self.assertFalse(res["registry"][0]["freshness"]["is_fresh"])

    def test_4_wrong_identity_blocked(self):
        report = make_valid_discovery_report()
        report["network_magic"] = 2
        report["tusdm_discovery"]["unit"] = "00" * 28
        report["minswap_pools"][0]["address"] = WRONG_SCRIPT_ADDR
        report["minswap_pools"][0]["msp_utxo_qty"] = 2
        res = mr.evaluate_market_readiness(report)

        self.assertEqual(res["registry_state"], "BLOCKED")
        self.assertEqual(res["overall_readiness"], "BLOCKED")
        self.assertFalse(res["execution_authorized"])
        reasons = res["registry"][0]["reasons"]
        self.assertIn("WRONG_NETWORK_IDENTITY", reasons)
        self.assertIn("WRONG_TUSDM_ASSET_IDENTITY", reasons)
        self.assertIn("WRONG_POOL_SCRIPT_IDENTITY", reasons)
        self.assertIn("WRONG_MSP_AUTH_TOKEN_COUNT", reasons)

    def test_5_incomplete_evidence_blocked(self):
        report = make_valid_discovery_report()
        report["tusdm_discovery"]["truncated"] = True
        report["minswap_pools"][0]["datum"] = None
        report["minswap_pools"][0]["block"] = None
        res = mr.evaluate_market_readiness(report)

        self.assertEqual(res["registry_state"], "BLOCKED")
        self.assertEqual(res["overall_readiness"], "BLOCKED")
        self.assertFalse(res["execution_authorized"])
        reasons = res["registry"][0]["reasons"]
        self.assertIn("TUSDM_HOLDERS_TRUNCATED", reasons)
        self.assertIn("INCOMPLETE_EVIDENCE_POOL_DATUM", reasons)
        self.assertIn("INCOMPLETE_EVIDENCE_POOL_BLOCK", reasons)

    def test_6_incompatible_market_dynamic_fee_and_wrong_abi_unsupported(self):
        report = make_valid_discovery_report()
        report["minswap_pools"][0]["datum"]["dynamic_fee_enabled"] = True
        res = mr.evaluate_market_readiness(report)

        self.assertEqual(res["registry_state"], "UNSUPPORTED")
        self.assertEqual(res["execution_compatibility"], "UNSUPPORTED")
        self.assertEqual(res["overall_readiness"], "UNSUPPORTED")
        self.assertFalse(res["compatibility_matrix"]["compatible"])
        self.assertFalse(res["execution_authorized"])
        self.assertIn("UNSUPPORTED_DYNAMIC_FEE_MODEL", res["registry"][0]["reasons"])

        valid_report = make_valid_discovery_report()
        wrong_abi = mr.evaluate_market_readiness(valid_report, vault_abi_version=3)
        self.assertEqual(wrong_abi["registry_state"], "VERIFIED")
        self.assertEqual(wrong_abi["execution_compatibility"], "UNSUPPORTED")
        self.assertEqual(wrong_abi["overall_readiness"], "UNSUPPORTED")
        self.assertFalse(wrong_abi["compatibility_matrix"]["compatible"])
        self.assertFalse(wrong_abi["execution_authorized"])
        self.assertIn("UNSUPPORTED_VAULT_ABI_VERSION_3", wrong_abi["reasons"])

    def test_7_synthetic_fixture_strict_separation(self):
        report = make_valid_discovery_report()

        rejected = mr.evaluate_market_readiness(
            copy.deepcopy(report),
            provenance=mr.DataProvenance.SYNTHETIC_FIXTURE,
            allow_synthetic=False,
        )
        self.assertEqual(rejected["registry_state"], "BLOCKED")
        self.assertEqual(rejected["overall_readiness"], "BLOCKED")
        self.assertTrue(rejected["is_synthetic"])
        self.assertFalse(rejected["execution_authorized"])
        self.assertIn("SYNTHETIC_FIXTURE_REJECTED", rejected["reasons"])

        allowed = mr.evaluate_market_readiness(
            copy.deepcopy(report),
            provenance=mr.DataProvenance.SYNTHETIC_FIXTURE,
            allow_synthetic=True,
        )
        self.assertEqual(allowed["provenance"], "SYNTHETIC_FIXTURE")
        self.assertEqual(allowed["overall_readiness"], "VERIFIED")
        self.assertTrue(allowed["is_synthetic"])
        self.assertTrue(allowed["registry"][0]["is_synthetic"])
        self.assertFalse(allowed["execution_authorized"])
        self.assertTrue(allowed["quant_engine_advisory_only"])

    def test_8_missing_discovery_report_fail_closed_blocked(self):
        res = mr.evaluate_market_readiness(None, provenance=mr.DataProvenance.REAL_PREPROD_DISCOVERY)
        self.assertEqual(res["registry_state"], "BLOCKED")
        self.assertEqual(res["execution_compatibility"], "BLOCKED")
        self.assertEqual(res["overall_readiness"], "BLOCKED")
        self.assertFalse(res["compatibility_matrix"]["compatible"])
        self.assertFalse(res["execution_authorized"])
        self.assertTrue(res["quant_engine_advisory_only"])
        self.assertIn("MISSING_DISCOVERY_REPORT", res["reasons"])

        with tempfile.TemporaryDirectory() as tmp:
            missing_path = Path(tmp) / "does_not_exist.json"
            out_path = Path(tmp) / "readiness.json"
            rc = mr.main(["--report", str(missing_path), "--out", str(out_path)])
            self.assertEqual(rc, 0)
            written = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(written["overall_readiness"], "BLOCKED")
            self.assertFalse(written["execution_authorized"])
            self.assertIn("MISSING_DISCOVERY_REPORT", written["reasons"])

    def test_discovered_state_and_cli_roundtrip(self):
        report = make_valid_discovery_report()
        report["minswap_pools"][0]["status"] = "DISCOVERED"
        entries = mr.build_market_registry(report)
        self.assertEqual(entries[0].state, mr.MarketState.DISCOVERED)
        self.assertFalse(entries[0].execution_authorized)

        with tempfile.TemporaryDirectory() as tmp:
            in_path = Path(tmp) / "report.json"
            out_path = Path(tmp) / "readiness.json"
            in_path.write_text(json.dumps(report), encoding="utf-8")
            rc = mr.main(["--synthetic-fixture", str(in_path), "--out", str(out_path)])
            self.assertEqual(rc, 0)
            written = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(written["overall_readiness"], "BLOCKED")
            self.assertIn("SYNTHETIC_FIXTURE_REJECTED", written["reasons"])


if __name__ == "__main__":
    unittest.main()
