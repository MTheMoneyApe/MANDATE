import { connection, NextResponse } from "next/server";

const PREPROD_BLOCKFROST_BASE = "https://cardano-preprod.blockfrost.io/api/v0";
const STALE_TIP_THRESHOLD_MS = 180_000; // 3 minutes

/**
 * Server-side Preprod network verification endpoint.
 * Reads BLOCKFROST_PREPROD_API_KEY / CARDANO_INDEXER_URL exclusively on the server.
 */
export async function GET() {
  await connection();
  const providerType = (process.env.CARDANO_PROVIDER_TYPE ?? "none").toLowerCase();
  const blockfrostKey = process.env.BLOCKFROST_PREPROD_API_KEY?.trim();
  const indexerUrl = process.env.CARDANO_INDEXER_URL?.trim();

  if (providerType === "blockfrost" && blockfrostKey) {
    try {
      const [genesisRes, latestRes] = await Promise.all([
        fetch(`${PREPROD_BLOCKFROST_BASE}/genesis`, {
          headers: { project_id: blockfrostKey },
          cache: "no-store",
        }),
        fetch(`${PREPROD_BLOCKFROST_BASE}/blocks/latest`, {
          headers: { project_id: blockfrostKey },
          cache: "no-store",
        }),
      ]);

      if (!genesisRes.ok || !latestRes.ok) {
        return NextResponse.json({
          status: "UNAVAILABLE",
          network: "unknown",
          provider: "blockfrost-preprod",
          reason: `Blockfrost Preprod returned HTTP ${genesisRes.status}/${latestRes.status}.`,
        });
      }

      const genesis = (await genesisRes.json()) as { network_magic?: number };
      const latest = (await latestRes.json()) as { slot?: number; time?: number };

      if (genesis.network_magic !== 1) {
        return NextResponse.json({
          status: "UNAVAILABLE",
          network: "unknown",
          provider: "blockfrost-preprod",
          reason: `Unexpected network_magic ${String(genesis.network_magic)} (expected Preprod magic 1).`,
        });
      }

      const tipTimeMs = typeof latest.time === "number" ? latest.time * 1000 : undefined;
      const isStale =
        tipTimeMs !== undefined && Date.now() - tipTimeMs > STALE_TIP_THRESHOLD_MS;

      return NextResponse.json({
        status: isStale ? "STALE" : "LIVE",
        network: "preprod",
        provider: "blockfrost-preprod",
        slot: latest.slot,
        tipTimeMs,
        reason: isStale
          ? "Blockfrost Preprod tip is stale (> 180s behind wall clock)."
          : "Independently verified Cardano Preprod (network_magic=1).",
      });
    } catch {
      return NextResponse.json({
        status: "UNAVAILABLE",
        network: "unknown",
        provider: "blockfrost-preprod",
        reason: "Failed to reach Blockfrost Preprod API.",
      });
    }
  }

  if (providerType === "indexer" && indexerUrl) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      network: "unknown",
      provider: "custom-indexer",
      reason:
        "Custom indexer verification requires live Preprod genesis magic confirmation (not reachable in current environment).",
    });
  }

  return NextResponse.json({
    status: "UNAVAILABLE",
    network: "unknown",
    provider: "none",
    reason:
      "No server-side Cardano Preprod provider configured (set CARDANO_PROVIDER_TYPE and BLOCKFROST_PREPROD_API_KEY in apps/web/.env.local).",
  });
}
