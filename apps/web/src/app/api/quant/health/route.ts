import { connection, NextResponse } from "next/server";
import { fetchBoundedQuantUpstream } from "@/lib/quant/server-guard";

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

  const upstream = await fetchBoundedQuantUpstream({
    url: `${baseUrl.replace(/\/$/, "")}/health`,
    method: "GET",
    apiKey,
  });

  if (!upstream.ok) {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        code: upstream.code,
        reason: upstream.reason,
      },
      { status: upstream.status }
    );
  }

  const data =
    upstream.data && typeof upstream.data === "object"
      ? (upstream.data as {
          abiVersion?: string;
          service?: string;
          timestampMs?: number;
        })
      : null;

  if (!data || typeof data.abiVersion !== "string") {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        code: "QUANT_UPSTREAM_INVALID",
        reason: "Quant Engine /health response failed schema validation.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    status: "LIVE",
    abiVersion: data.abiVersion,
    service: typeof data.service === "string" ? data.service : "mandate-quant",
    timestampMs:
      typeof data.timestampMs === "number" ? data.timestampMs : Date.now(),
    reason: "Quant Engine /health responded OK (advisory-only).",
  });
}
