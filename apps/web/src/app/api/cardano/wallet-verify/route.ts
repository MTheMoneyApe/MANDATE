import { preprodReader } from "@/lib/wallet/preprod-server";
import { NextResponse } from "next/server";
import {
  validateClaimedUtxoShape,
  verifyClaimedUtxoOnPreprod,
  type ClaimedWalletUtxo,
} from "@/lib/wallet/preprod-verify";

const MAX_BODY_BYTES = 16_384;

/**
 * Independently verifies that a CIP-30 wallet reporting networkId === 0
 * controls an actual UNSPENT UTxO on Cardano Preprod matching:
 * txHash, outputIndex, addressBech32, and exact Value (lovelace + native assets).
 */
export async function POST(request: Request) {
  const rawText = await request.text();
  if (rawText.length > MAX_BODY_BYTES) {
    return NextResponse.json(
      {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: "Wallet verification payload exceeds maximum allowed size.",
      },
      { status: 413 }
    );
  }

  let body: { changeAddressBech32?: string; utxos?: unknown[] };
  try {
    body = JSON.parse(rawText) as {
      changeAddressBech32?: string;
      utxos?: unknown[];
    };
  } catch {
    return NextResponse.json(
      {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: "Malformed JSON in wallet verification request.",
      },
      { status: 400 }
    );
  }

  const reader = preprodReader();
  if (!reader) {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason:
        "Independent Preprod infrastructure is not configured on the server; CIP-30 networkId=0 cannot be assumed to be Preprod.",
    });
  }

  const rawUtxos = Array.isArray(body?.utxos) ? body.utxos : [];
  if (rawUtxos.length === 0) {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason:
        "Connected testnet wallet has 0 UTxOs to verify on Preprod; operations remain fail-closed until funded on Preprod.",
    });
  }

  const first = rawUtxos[0];
  if (!validateClaimedUtxoShape(first)) {
    return NextResponse.json(
      {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason:
          "Claimed UTxO failed structural validation (requires 32-byte txHash, non-negative outputIndex, addr_test1 Bech32 address, and BigInt value).",
      },
      { status: 400 }
    );
  }

  const result = await verifyClaimedUtxoOnPreprod({
    claimed: first as ClaimedWalletUtxo,
    readPreprod: async (path) => {
      if ((await reader.network()).stale) throw new Error("Stale tip");
      return reader.get(path);
    },
  });

  return NextResponse.json(result);
}
