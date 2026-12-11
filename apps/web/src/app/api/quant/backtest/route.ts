import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const baseUrl = process.env.MANDATE_QUANT_API_URL?.trim();
  const apiKey = process.env.MANDATE_QUANT_API_KEY?.trim();

  if (!baseUrl) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      advisoryOnly: true,
      reason:
        "QUANT_API_UNAVAILABLE: MANDATE_QUANT_API_URL is not configured on the server.",
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        reason: "Invalid JSON body for /v1/backtest.",
      },
      { status: 400 }
    );
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) headers["x-api-key"] = apiKey;

    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/backtest`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        advisoryOnly: true,
        reason: `Quant Engine /v1/backtest returned HTTP ${res.status}.`,
      });
    }

    const data = (await res.json()) as {
      abiVersion?: string;
      metrics?: {
        observationCount: number;
        rebalanceCount: number;
        estimatedTurnoverBps: number;
      };
    };

    return NextResponse.json({
      status: "LIVE",
      advisoryOnly: true,
      abiVersion: data.abiVersion,
      metrics: data.metrics,
      reason: "Advisory backtest completed.",
    });
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      advisoryOnly: true,
      reason: "Failed to reach Quant Engine /v1/backtest endpoint.",
    });
  }
}
