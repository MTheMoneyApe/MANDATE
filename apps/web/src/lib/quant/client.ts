import { computeMandatoryMinOutAtoms } from "@/lib/domain/policy-math";
import type { VaultRecord } from "@/lib/types/ui";
import type {
  QuantBacktestRequest,
  QuantBacktestResponse,
  QuantEngineClient,
  QuantHealthResponse,
  QuantProposalApiPayload,
  QuantProposalRequest,
  QuantProposalValidatedResult,
} from "./types";

const EXPECTED_QUANT_ABI = "m04-v1";
const MIN_OBSERVATIONS_REQUIRED = 30;

/**
 * Strictly validates an advisory Quant Engine proposal response against the live
 * vault state and M01/M04 invariants.
 */
export function validateQuantProposalResponse(
  payload: QuantProposalApiPayload,
  vault: VaultRecord,
  nowMs: number
): QuantProposalValidatedResult {
  const errors: string[] = [];

  if (payload.abiVersion !== EXPECTED_QUANT_ABI) {
    errors.push(
      `Incompatible Quant Engine ABI: expected "${EXPECTED_QUANT_ABI}", got "${payload.abiVersion}".`
    );
  }

  if (payload.advisoryOnly !== true) {
    errors.push("Quant Engine responses must explicitly declare advisoryOnly=true.");
  }

  // Enforce M01/M04 30-observation history gate
  if (payload.observationCount < MIN_OBSERVATIONS_REQUIRED) {
    if (payload.decision === "PROPOSE" || payload.intent !== null) {
      errors.push(
        `HOLD / INSUFFICIENT_HISTORY violation: received PROPOSE with only ${payload.observationCount} observations (< 30 required).`
      );
    }
  }

  // Verify vault UTxO & Thread NFT binding
  const expectedThreadNft = `${vault.threadNftPolicy}${vault.threadNftName}`;
  if (payload.threadNftUnit !== expectedThreadNft) {
    errors.push(
      `Thread NFT mismatch: proposal bound to ${payload.threadNftUnit}, vault holds ${expectedThreadNft}.`
    );
  }

  if (
    payload.vaultRef.transaction_id !== vault.vaultRef.transaction_id ||
    payload.vaultRef.output_index !== vault.vaultRef.output_index
  ) {
    errors.push("Proposal vault_ref UTxO does not match current vault UTxO.");
  }

  if ((payload.decision === "PROPOSE") !== (payload.intent !== null)) {
    errors.push("Proposal decision does not match the presence of an intent.");
  }

  if (payload.intent) {
    const intent = payload.intent;
    if (intent.vault_ref.transaction_id !== vault.vaultRef.transaction_id ||
        intent.vault_ref.output_index !== vault.vaultRef.output_index ||
        intent.oracle_sequence !== vault.oracleDatum.sequence ||
        intent.offer.policy !== vault.offerAsset.id.policy ||
        intent.offer.name !== vault.offerAsset.id.name ||
        intent.ask.policy !== vault.askAsset.id.policy ||
        intent.ask.name !== vault.askAsset.id.name) {
      errors.push("Intent input, oracle sequence, or asset pair differs from the vault.");
    }
    if (intent.expected_nonce !== vault.datum.nonce) {
      errors.push(
        `Nonce mismatch: intent expects ${intent.expected_nonce}, vault nonce is ${vault.datum.nonce}.`
      );
    }
    if (intent.policy_version !== vault.datum.policy_version) {
      errors.push(
        `Policy version mismatch: intent expects v${intent.policy_version}, vault is v${vault.datum.policy_version}.`
      );
    }
    if (intent.expires_at_ms <= nowMs) {
      errors.push("Proposal intent has expired (expires_at_ms <= now).");
    }

    // Verify BigInt slippage floor
    try {
      const mandatoryMinOut = computeMandatoryMinOutAtoms({
        offeredAtoms: BigInt(intent.offered_atoms),
        oracleNumerator: BigInt(vault.oracleDatum.numerator),
        oracleDenominator: BigInt(vault.oracleDatum.denominator),
        offerDecimals: vault.datum.policy.oracle.offer_decimals,
        askDecimals: vault.datum.policy.oracle.ask_decimals,
        slippageBps: vault.datum.policy.max_slippage_bps,
      });
      if (BigInt(intent.min_out_atoms) < mandatoryMinOut) {
        errors.push(
          `Slippage breach: intent min_out_atoms (${intent.min_out_atoms}) < M01 mandatory ceiling (${mandatoryMinOut.toString()}).`
        );
      }
    } catch (err) {
      errors.push(
        `Invalid atomic quantities in intent: ${err instanceof Error ? err.message : "parse error"}`
      );
    }
  }

  if (errors.length > 0) {
    return {
      status: "LIVE",
      advisoryOnly: true,
      decision: "REJECTED",
      validationErrors: errors,
      payload,
      reason: `Proposal rejected by client-side M01/M04 validation (${errors.length} violation(s)).`,
    };
  }

  return {
    status: "LIVE",
    advisoryOnly: true,
    decision: payload.decision,
    validationErrors: [],
    payload,
    reason:
      payload.decision === "PROPOSE"
        ? "Advisory proposal passed M01/M04 validation. Execution remains gated."
        : `Advisory HOLD / ${payload.holdReason ??
          (payload.observationCount < MIN_OBSERVATIONS_REQUIRED ? "INSUFFICIENT_HISTORY" : "NO_ACTION")}.`,
  };
}

/**
 * HTTP client calling MANDATE's server-side proxy routes (`/api/quant/*`)
 * so Quant API keys remain strictly server-side.
 */
export class HttpQuantEngineClient implements QuantEngineClient {
  constructor(private readonly fetchImpl?: typeof fetch) {}

  private runFetch(input: RequestInfo | URL, init?: RequestInit) {
    const fn = this.fetchImpl ?? globalThis.fetch;
    return fn(input, init);
  }

  async getHealth(): Promise<QuantHealthResponse> {
    try {
      const res = await this.runFetch("/api/quant/health", {
        cache: "no-store",
      });
      const body = (await res.json()) as QuantHealthResponse;
      return body;
    } catch {
      return {
        status: "UNAVAILABLE",
        reason: "Unable to reach /api/quant/health endpoint.",
      };
    }
  }

  async requestProposal(
    req: QuantProposalRequest,
    vault: VaultRecord,
    nowMs = Date.now()
  ): Promise<QuantProposalValidatedResult> {
    try {
      const res = await this.runFetch("/api/quant/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const body = (await res.json()) as {
        status: "LIVE" | "UNAVAILABLE";
        payload?: QuantProposalApiPayload;
        reason?: string;
      };
      if (body.status !== "LIVE" || !body.payload) {
        return {
          status: "UNAVAILABLE",
          advisoryOnly: true,
          decision: "HOLD",
          validationErrors: [],
          reason: body.reason ?? "Quant Engine backend unavailable.",
        };
      }
      return validateQuantProposalResponse(body.payload, vault, nowMs);
    } catch {
      return {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        decision: "HOLD",
        validationErrors: [],
        reason: "Network error contacting /api/quant/proposals.",
      };
    }
  }

  async runBacktest(req: QuantBacktestRequest): Promise<QuantBacktestResponse> {
    try {
      const res = await this.runFetch("/api/quant/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      return (await res.json()) as QuantBacktestResponse;
    } catch {
      return {
        status: "UNAVAILABLE",
        advisoryOnly: true,
        reason: "Network error contacting /api/quant/backtest.",
      };
    }
  }
}

export const quantClient: QuantEngineClient = new HttpQuantEngineClient();
