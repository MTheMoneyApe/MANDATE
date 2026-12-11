import { NextResponse } from "next/server";
import {
  fetchBoundedQuantUpstream,
  readBoundedRequestJson,
  validateProposalRequestPayload,
  validateUpstreamProposalPayload,
} from "@/lib/quant/server-guard";

export async function POST(request: Request) {
  const parsed = await readBoundedRequestJson(request);
  if (!parsed.ok) {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        code: parsed.code,
        reason: parsed.reason,
      },
      { status: parsed.status }
    );
  }

  const validated = validateProposalRequestPayload(parsed.data);
  if (!validated.ok) {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        code: "INVALID_REQUEST",
        reason: validated.reason,
      },
      { status: 400 }
    );
  }

  const baseUrl = process.env.MANDATE_QUANT_API_URL?.trim();
  const apiKey = process.env.MANDATE_QUANT_API_KEY?.trim();

  if (!baseUrl) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      advisoryOnly: true,
      code: "QUANT_API_UNAVAILABLE",
      reason:
        "QUANT_API_UNAVAILABLE: MANDATE_QUANT_API_URL is not configured on the server.",
    });
  }

  const upstream = await fetchBoundedQuantUpstream({
    url: `${baseUrl.replace(/\/$/, "")}/v1/proposals`,
    method: "POST",
    apiKey,
    body: validated.sanitized,
  });

  if (!upstream.ok) {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        code: upstream.code,
        reason: upstream.reason,
      },
      { status: upstream.status }
    );
  }

  if (!validateUpstreamProposalPayload(upstream.data)) {
    return NextResponse.json(
      {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        code: "QUANT_UPSTREAM_INVALID",
        reason:
          "Quant Engine /v1/proposals response failed server-side schema validation.",
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    status: "LIVE",
    advisoryOnly: true,
    payload: upstream.data,
  });
}
