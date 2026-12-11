import { NextResponse } from "next/server";

const PREPROD_BLOCKFROST_BASE = "https://cardano-preprod.blockfrost.io/api/v0";

/**
 * Independently verifies that a CIP-30 wallet reporting networkId === 0
 * actually corresponds to Cardano Preprod rather than Preview/Devnet/SanchoNet.
 */
export async function POST(request: Request) {
  let body: { changeAddressHex?: string; utxoRefs?: string[] };
  try {
    body = (await request.json()) as {
      changeAddressHex?: string;
      utxoRefs?: string[];
    };
  } catch {
    return NextResponse.json(
      {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: "Malformed wallet verification request payload.",
      },
      { status: 400 }
    );
  }

  const providerType = (process.env.CARDANO_PROVIDER_TYPE ?? "none").toLowerCase();
  const blockfrostKey = process.env.BLOCKFROST_PREPROD_API_KEY?.trim();

  if (providerType !== "blockfrost" || !blockfrostKey) {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason:
        "Independent Preprod infrastructure is not configured on the server; CIP-30 networkId=0 cannot be assumed to be Preprod.",
    });
  }

  const utxoRefs = Array.isArray(body.utxoRefs) ? body.utxoRefs : [];
  if (utxoRefs.length === 0) {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "LIVE",
      reason:
        "Connected testnet wallet has 0 UTxOs to cross-verify against Preprod; operations remain fail-closed until funded on Preprod.",
    });
  }

  // Verify the first UTxO's txHash exists on Preprod
  const [firstTxHash] = utxoRefs[0].split("#");
  if (!firstTxHash || !/^[0-9a-fA-F]{64}$/.test(firstTxHash)) {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "LIVE",
      reason: "Wallet UTxO reference format is invalid for Preprod verification.",
    });
  }

  try {
    const txRes = await fetch(`${PREPROD_BLOCKFROST_BASE}/txs/${firstTxHash}`, {
      headers: { project_id: blockfrostKey },
      cache: "no-store",
    });

    if (txRes.ok) {
      return NextResponse.json({
        verifiedOnPreprod: true,
        status: "LIVE",
        reason: `Wallet UTxO ${firstTxHash.slice(0, 12)}... independently confirmed on Cardano Preprod.`,
      });
    }

    if (txRes.status === 404) {
      return NextResponse.json({
        verifiedOnPreprod: false,
        status: "LIVE",
        reason:
          "Wallet UTxO not found on Cardano Preprod (wallet may be on Preview, Devnet, or SanchoNet despite networkId=0).",
      });
    }

    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason: `Preprod verification returned HTTP ${txRes.status}.`,
    });
  } catch {
    return NextResponse.json({
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason: "Network failure contacting Preprod verification provider.",
    });
  }
}
