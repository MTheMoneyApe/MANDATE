import { connection, NextResponse } from "next/server";

export async function GET() {
  await connection();
  const baseUrl = process.env.MANDATE_QUANT_API_URL?.trim();
  const apiKey = process.env.MANDATE_QUANT_API_KEY?.trim();

  if (!baseUrl) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      reason:
        "QUANT_API_UNAVAILABLE: MANDATE_QUANT_API_URL is not configured on the server (M04 Quant Engine not deployed in this repository).",
    });
  }

  try {
    const headers: Record<string, string> = {};
    if (apiKey) headers["x-api-key"] = apiKey;

    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/health`, {
      headers,
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        reason: `Quant Engine /health returned HTTP ${res.status}.`,
      });
    }

    const data = (await res.json()) as {
      abiVersion?: string;
      service?: string;
      timestampMs?: number;
    };

    return NextResponse.json({
      status: "LIVE",
      abiVersion: data.abiVersion ?? "unknown",
      service: data.service ?? "mandate-quant",
      timestampMs: data.timestampMs ?? Date.now(),
      reason: "Quant Engine /health responded OK (advisory-only).",
    });
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      reason: "Failed to reach Quant Engine /health endpoint.",
    });
  }
}
