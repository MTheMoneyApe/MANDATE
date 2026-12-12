/**
 * Server-side security guardrails for `/api/quant/*` proxy routes.
 *
 * Enforces:
 * - Strict request body size cap (16 KiB -> HTTP 413)
 * - Strict upstream response size cap (64 KiB -> HTTP 502)
 * - Deterministic upstream timeout (8s -> HTTP 504 QUANT_API_TIMEOUT)
 * - Strict request schema allowlisting & explicit rejection of any
 *   client-declared oracle price/observation data (HTTP 400).
 * - Strict upstream response schema validation (HTTP 502 on malformed response).
 */

export const MAX_QUANT_REQUEST_BYTES = 16_384;
export const MAX_QUANT_RESPONSE_BYTES = 65_536;
export const QUANT_TIMEOUT_MS = 8_000;

const FORBIDDEN_ORACLE_KEYS = new Set([
  "oracle",
  "oracledatum",
  "oracleprice",
  "price",
  "numerator",
  "denominator",
  "observed_at_ms",
  "observedatms",
  "oraclesequence",
  "oracle_sequence",
]);

function containsForbiddenOracleKey(value: unknown, depth = 0): string | null {
  if (depth > 6 || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenOracleKey(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_ORACLE_KEYS.has(k.toLowerCase())) {
      return k;
    }
    const nested = containsForbiddenOracleKey(v, depth + 1);
    if (nested) return nested;
  }
  return null;
}

export async function readBoundedRequestJson(
  request: Request
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; code: string; reason: string }
> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_QUANT_REQUEST_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      reason: `Request exceeds ${MAX_QUANT_REQUEST_BYTES} byte limit.`,
    };
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      status: 400,
      code: "MALFORMED_BODY",
      reason: "Unable to read request body.",
    };
  }

  if (new TextEncoder().encode(rawText).byteLength > MAX_QUANT_REQUEST_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      reason: `Request exceeds ${MAX_QUANT_REQUEST_BYTES} byte limit.`,
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_JSON",
      reason: "Request body must be valid JSON.",
    };
  }

  const forbiddenKey = containsForbiddenOracleKey(data);
  if (forbiddenKey) {
    return {
      ok: false,
      status: 400,
      code: "CLIENT_ORACLE_DATA_FORBIDDEN",
      reason: `Client-declared oracle field "${forbiddenKey}" is forbidden; oracle observations must be sourced server-side.`,
    };
  }

  return { ok: true, data };
}

export function validateProposalRequestPayload(
  data: unknown
):
  | {
      ok: true;
      sanitized: {
        vaultId: string;
        vaultRef: { transaction_id: string; output_index: number };
        threadNftUnit: string;
        expectedNonce: number;
        policyVersion: number;
      };
    }
  | { ok: false; reason: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "Proposal request must be a JSON object." };
  }
  const obj = data as Record<string, unknown>;
  if (
    typeof obj.vaultId !== "string" ||
    obj.vaultId.trim().length === 0 ||
    obj.vaultId.length > 128
  ) {
    return { ok: false, reason: "vaultId must be a non-empty string (<= 128 chars)." };
  }
  const vaultRef = obj.vaultRef as Record<string, unknown> | undefined;
  if (
    !vaultRef ||
    typeof vaultRef.transaction_id !== "string" ||
    !/^[0-9a-f]{64}$/i.test(vaultRef.transaction_id) ||
    typeof vaultRef.output_index !== "number" ||
    !Number.isInteger(vaultRef.output_index) ||
    vaultRef.output_index < 0
  ) {
    return {
      ok: false,
      reason: "vaultRef requires 64-char hex transaction_id and non-negative integer output_index.",
    };
  }
  if (
    typeof obj.threadNftUnit !== "string" ||
    !/^[0-9a-f]{56,120}$/i.test(obj.threadNftUnit)
  ) {
    return {
      ok: false,
      reason: "threadNftUnit must be a valid hex policyId + assetName.",
    };
  }
  if (
    typeof obj.expectedNonce !== "number" ||
    !Number.isInteger(obj.expectedNonce) ||
    obj.expectedNonce < 0
  ) {
    return { ok: false, reason: "expectedNonce must be a non-negative integer." };
  }
  if (
    typeof obj.policyVersion !== "number" ||
    !Number.isInteger(obj.policyVersion) ||
    obj.policyVersion < 0
  ) {
    return { ok: false, reason: "policyVersion must be a non-negative integer." };
  }

  return {
    ok: true,
    sanitized: {
      vaultId: obj.vaultId.trim(),
      vaultRef: {
        transaction_id: vaultRef.transaction_id.toLowerCase(),
        output_index: vaultRef.output_index,
      },
      threadNftUnit: obj.threadNftUnit.toLowerCase(),
      expectedNonce: obj.expectedNonce,
      policyVersion: obj.policyVersion,
    },
  };
}

export function validateBacktestRequestPayload(
  data: unknown
):
  | {
      ok: true;
      sanitized: {
        pair: string;
        lookbackDays: number;
        driftThresholdBps: number;
      };
    }
  | { ok: false; reason: string } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "Backtest request must be a JSON object." };
  }
  const obj = data as Record<string, unknown>;
  if (
    typeof obj.pair !== "string" ||
    !/^[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}$/.test(obj.pair)
  ) {
    return { ok: false, reason: 'pair must match "ASSET/ASSET" (e.g. "ADA/USDM").' };
  }
  if (
    typeof obj.lookbackDays !== "number" ||
    !Number.isInteger(obj.lookbackDays) ||
    obj.lookbackDays < 1 ||
    obj.lookbackDays > 365
  ) {
    return { ok: false, reason: "lookbackDays must be an integer between 1 and 365." };
  }
  if (
    typeof obj.driftThresholdBps !== "number" ||
    !Number.isInteger(obj.driftThresholdBps) ||
    obj.driftThresholdBps < 1 ||
    obj.driftThresholdBps > 5_000
  ) {
    return {
      ok: false,
      reason: "driftThresholdBps must be an integer between 1 and 5000.",
    };
  }
  return {
    ok: true,
    sanitized: {
      pair: obj.pair,
      lookbackDays: obj.lookbackDays,
      driftThresholdBps: obj.driftThresholdBps,
    },
  };
}

export async function fetchBoundedQuantUpstream(params: {
  url: string;
  method: "GET" | "POST";
  apiKey?: string;
  body?: unknown;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 502 | 504; code: string; reason: string }
> {
  const {
    url,
    method,
    apiKey,
    body,
    timeoutMs = QUANT_TIMEOUT_MS,
    fetchImpl,
  } = params;
  const doFetch = fetchImpl ?? globalThis.fetch;

  const headers: Record<string, string> = {};
  if (method === "POST") headers["Content-Type"] = "application/json";
  if (apiKey) headers["x-api-key"] = apiKey;

  let res: Response;
  try {
    res = await doFetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      status: isTimeout ? 504 : 502,
      code: isTimeout ? "QUANT_API_TIMEOUT" : "QUANT_API_UNAVAILABLE",
      reason: isTimeout
        ? `Quant Engine upstream timed out after ${timeoutMs} ms.`
        : "Failed to reach Quant Engine upstream.",
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: 502,
      code: "QUANT_UPSTREAM_HTTP_ERROR",
      reason: `Quant Engine upstream returned HTTP ${res.status}.`,
    };
  }

  const rawText = await res.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_QUANT_RESPONSE_BYTES) {
    return {
      ok: false,
      status: 502,
      code: "QUANT_RESPONSE_TOO_LARGE",
      reason: `Quant Engine response exceeded ${MAX_QUANT_RESPONSE_BYTES} byte safety cap.`,
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      status: 502,
      code: "QUANT_UPSTREAM_INVALID_JSON",
      reason: "Quant Engine upstream returned malformed JSON.",
    };
  }
}

export function validateUpstreamProposalPayload(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return (
    typeof obj.abiVersion === "string" &&
    obj.advisoryOnly === true &&
    (obj.decision === "PROPOSE" || obj.decision === "HOLD") &&
    typeof obj.observationCount === "number" &&
    Number.isInteger(obj.observationCount) &&
    obj.observationCount >= 0
  );
}
