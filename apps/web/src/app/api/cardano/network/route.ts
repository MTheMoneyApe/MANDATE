import { connection, NextResponse } from "next/server";
import { preprodReader } from "@/lib/wallet/preprod-server";

export async function GET() {
  await connection();
  const reader = preprodReader();
  try {
    if (reader) {
      const { slot, tipTimeMs, stale } = await reader.network();
      return NextResponse.json({
        status: stale ? "STALE" : "LIVE", network: "preprod",
        provider: reader.provider, slot, tipTimeMs,
        reason: stale ? "The latest block is over three minutes old." : "Preprod network magic and tip verified.",
      });
    }
  } catch {
    // Never forward upstream response bodies or transport errors.
  }
  return NextResponse.json({
    status: "UNAVAILABLE", network: "unknown", provider: reader?.provider ?? "none",
    reason: reader ? "Unable to verify Preprod genesis and tip." : "No supported Preprod provider configured.",
  });
}
