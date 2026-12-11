"""Local attested state supplied by an independently trusted data publisher."""
import hmac
import json
from pathlib import Path

from .models import Snapshot

DOMAIN = b"MANDATE_M04_SNAPSHOT_V1\0"
MAX_BYTES = 1_000_000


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
        return Snapshot.model_validate(json.loads(payload))
    except (OSError, ValueError, RecursionError):
        return None
