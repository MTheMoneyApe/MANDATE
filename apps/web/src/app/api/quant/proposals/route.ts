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
        reason: "Invalid JSON body for /v1/proposals.",
      },
      { status: 400 }
    );
  }

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) headers["x-api-key"] = apiKey;

    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/proposals`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        advisoryOnly: true,
        reason: `Quant Engine /v1/proposals returned HTTP ${res.status}.`,
      });
    }

    const payload = await res.json();
    return NextResponse.json({
      status: "LIVE",
      advisoryOnly: true,
      payload,
    });
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      advisoryOnly: true,
      reason: "Failed to reach Quant Engine /v1/proposals endpoint.",
    });
  }
}
