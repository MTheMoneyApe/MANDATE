"""Local attested state supplied by an independently trusted data publisher."""
import hmac
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from .models import Snapshot

DOMAIN = b"MANDATE_M07_SNAPSHOT_V2\0"
MAX_BYTES = 1_000_000


def unique_keys(items: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in items:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def load_snapshot(path: Path | None, key: bytes | None) -> Snapshot | None:
    if path is None or key is None:
        return None
    try:
        # Keep the MAC and payload together so atomic renames cannot mix versions.
        with path.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            return None
        signature, payload = raw.split(b"\n", 1)
        expected = hmac.digest(key, DOMAIN + payload, "sha256").hex().encode()
        if not hmac.compare_digest(signature, expected):
            return None
        return Snapshot.model_validate(json.loads(payload, object_pairs_hook=unique_keys))
    except (OSError, ValueError, RecursionError):
        return None

def accept_snapshot(
    snapshot: Snapshot, state_path: Path, network: str, oracle_policy: str, oracle_updater: str,
) -> bool:
    """Persist high-water marks atomically across requests and process restarts."""
    oracle, vault = snapshot.oracle, snapshot.vault
    if (snapshot.network, oracle.policy, oracle.script, oracle.updater) != (
        network, oracle_policy, oracle_policy, oracle_updater,
    ):
        return False

    # Compare immutable datum and balances for the same UTxO. Market history and
    # ingestion time can change independently of the Vault.
    vault_state = json.dumps(snapshot.model_dump(exclude={
        "oracle", "history", "observed_at_ms", "interval_ms", "fixed_fee_lovelace", "variable_fee_bps",
    }), sort_keys=True)
    oracle_state = oracle.model_dump_json()
    oracle_ref = oracle.ref.model_dump_json()
    try:
        with closing(sqlite3.connect(state_path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS oracle_cursor (
                network TEXT, policy TEXT, sequence INTEGER, observed INTEGER, ref TEXT, datum TEXT,
                PRIMARY KEY(network, policy))""")
            db.execute("""CREATE TABLE IF NOT EXISTS vault_cursor (
                network TEXT, thread TEXT, nonce INTEGER, version INTEGER, observed INTEGER,
                ref TEXT, datum TEXT, PRIMARY KEY(network, thread))""")

            previous = db.execute(
                "SELECT sequence, observed, ref, datum FROM oracle_cursor WHERE network=? AND policy=?",
                (network, oracle.policy),
            ).fetchone()
            if previous:
                seq, observed, old_ref, datum = previous
                if oracle.sequence < seq or oracle.observed_at_ms < observed:
                    return False
                if oracle.sequence == seq and oracle_state != datum:
                    return False
                if oracle.sequence > seq and (
                    oracle.observed_at_ms <= observed
                    or oracle_ref == old_ref
                ):
                    return False

            previous = db.execute(
                "SELECT nonce, version, observed, ref, datum FROM vault_cursor WHERE network=? AND thread=?",
                (network, vault.threadNftUnit),
            ).fetchone()
            ref = vault.vaultRef.model_dump_json()
            if previous:
                nonce, version, observed, old_ref, datum = previous
                if (vault.expectedNonce < nonce or vault.policyVersion < version
                        or snapshot.observed_at_ms < observed):
                    return False
                if ref == old_ref and vault_state != datum:
                    return False
                if ref != old_ref and (
                    snapshot.observed_at_ms <= observed or vault.expectedNonce <= nonce
                ):
                    return False

            db.execute("INSERT OR REPLACE INTO oracle_cursor VALUES (?, ?, ?, ?, ?, ?)",
                       (network, oracle.policy, oracle.sequence, oracle.observed_at_ms, oracle_ref, oracle_state))
            db.execute("INSERT OR REPLACE INTO vault_cursor VALUES (?, ?, ?, ?, ?, ?, ?)",
                       (network, vault.threadNftUnit, vault.expectedNonce, vault.policyVersion,
                        snapshot.observed_at_ms, ref, vault_state))
            return True
    except (OSError, sqlite3.Error):
        return False
