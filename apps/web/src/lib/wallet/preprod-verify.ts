import type { DecodedNativeAsset } from "./cbor";

export interface ClaimedWalletUtxo {
  txHash: string;
  outputIndex: number;
  addressBech32: string;
  lovelace: string;
  assets: DecodedNativeAsset[];
}

export interface BlockfrostAddressUtxo {
  tx_hash: string;
  output_index: number;
  address?: string;
  amount: { unit: string; quantity: string }[];
}

export interface PreprodUtxoVerificationResult {
  verifiedOnPreprod: boolean;
  status: "LIVE" | "UNAVAILABLE";
  reason: string;
}

const PREPROD_BLOCKFROST_BASE = "https://cardano-preprod.blockfrost.io/api/v0";
const VERIFY_TIMEOUT_MS = 8_000;

function normalizeAmountMap(
  lovelace: string,
  assets: { unit: string; quantity: string }[]
): Map<string, bigint> {
  const map = new Map<string, bigint>();
  map.set("lovelace", BigInt(lovelace));
  for (const a of assets) {
    const unit = a.unit.toLowerCase();
    const qty = BigInt(a.quantity);
    if (qty > 0n) {
      map.set(unit, (map.get(unit) ?? 0n) + qty);
    }
  }
  return map;
}

function mapsEqual(a: Map<string, bigint>, b: Map<string, bigint>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a.entries()) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

export function validateClaimedUtxoShape(u: unknown): u is ClaimedWalletUtxo {
  if (!u || typeof u !== "object") return false;
  const obj = u as Record<string, unknown>;
  if (typeof obj.txHash !== "string" || !/^[0-9a-f]{64}$/i.test(obj.txHash)) {
    return false;
  }
  if (
    typeof obj.outputIndex !== "number" ||
    !Number.isInteger(obj.outputIndex) ||
    obj.outputIndex < 0
  ) {
    return false;
  }
  if (
    typeof obj.addressBech32 !== "string" ||
    !obj.addressBech32.startsWith("addr_test1") ||
    obj.addressBech32.length < 30 ||
    obj.addressBech32.length > 160
  ) {
    return false;
  }
  if (typeof obj.lovelace !== "string" || !/^\d+$/.test(obj.lovelace)) {
    return false;
  }
  if (!Array.isArray(obj.assets)) return false;
  for (const a of obj.assets) {
    if (
      !a ||
      typeof a !== "object" ||
      typeof (a as { unit?: unknown }).unit !== "string" ||
      typeof (a as { quantity?: unknown }).quantity !== "string" ||
      !/^\d+$/.test((a as { quantity: string }).quantity)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Independently verifies a claimed wallet UTxO against Cardano Preprod's
 * unspent UTxO set at the exact claimed Bech32 address.
 *
 * Verifies ALL of:
 * 1. Exact tx_hash
 * 2. Exact output_index
 * 3. Exact Bech32 address (and Preprod `addr_test1...` prefix)
 * 4. Exact Value (BigInt lovelace + every native asset unit & quantity)
 * 5. Currently UNSPENT status (present in `/addresses/{address}/utxos`)
 */
export async function verifyClaimedUtxoOnPreprod(params: {
  claimed: ClaimedWalletUtxo;
  blockfrostKey?: string;
  readPreprod?: (path: string) => Promise<Response>;
  fetchImpl?: typeof fetch;
}): Promise<PreprodUtxoVerificationResult> {
  const { claimed, blockfrostKey, fetchImpl } = params;
  const doFetch = fetchImpl ?? globalThis.fetch;

  const path = `/addresses/${encodeURIComponent(
    claimed.addressBech32
  )}/utxos?count=100`;

  let res: Response;
  try {
    if (!params.readPreprod && !blockfrostKey) throw new Error("Missing provider");
    res = params.readPreprod ? await params.readPreprod(path) : await doFetch(PREPROD_BLOCKFROST_BASE + path, {
      redirect: "error",
      headers: { project_id: blockfrostKey ?? "" },
      cache: "no-store",
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
  } catch {
    return {
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason: "Timed out or failed contacting Preprod UTxO verification provider.",
    };
  }

  if (res.status === 404) {
    return {
      verifiedOnPreprod: false,
      status: "LIVE",
      reason:
        "Claimed address has no unspent UTxOs on Cardano Preprod (wallet may be on Preview/Devnet or UTxO is spent).",
    };
  }

  if (!res.ok) {
    return {
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason: `Preprod address UTxO verification returned HTTP ${res.status}.`,
    };
  }

  let liveUtxos: BlockfrostAddressUtxo[];
  try {
    const parsed = await res.json();
    if (!Array.isArray(parsed)) {
      return {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: "Malformed UTxO list returned by Preprod provider.",
      };
    }
    liveUtxos = parsed as BlockfrostAddressUtxo[];
  } catch {
    return {
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason: "Unable to parse Preprod provider response JSON.",
    };
  }

  const targetTx = claimed.txHash.toLowerCase();
  const match = liveUtxos.find(
    (u) =>
      typeof u.tx_hash === "string" &&
      u.tx_hash.toLowerCase() === targetTx &&
      u.output_index === claimed.outputIndex
  );

  if (!match) {
    return {
      verifiedOnPreprod: false,
      status: "LIVE",
      reason:
        "Claimed UTxO (tx_hash + output_index) is either spent, does not belong to the claimed address, or does not exist on Preprod.",
    };
  }

  // If provider includes address on each UTxO entry, assert exact match
  if (match.address && match.address !== claimed.addressBech32) {
    return {
      verifiedOnPreprod: false,
      status: "LIVE",
      reason: "On-chain UTxO address does not match wallet's claimed address.",
    };
  }

  // Exact BigInt Value match (lovelace + native assets)
  const claimedMap = normalizeAmountMap(claimed.lovelace, claimed.assets);
  const onChainLovelace =
    match.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0";
  const onChainAssets = match.amount.filter((a) => a.unit !== "lovelace");
  const onChainMap = normalizeAmountMap(onChainLovelace, onChainAssets);

  if (!mapsEqual(claimedMap, onChainMap)) {
    return {
      verifiedOnPreprod: false,
      status: "LIVE",
      reason:
        "Claimed UTxO value (lovelace or native assets) does not match the unspent Preprod UTxO.",
    };
  }

  return {
    verifiedOnPreprod: true,
    status: "LIVE",
    reason: `Verified unspent Preprod UTxO ${targetTx.slice(0, 12)}...#${claimed.outputIndex} at exact wallet address and value.`,
  };
}
