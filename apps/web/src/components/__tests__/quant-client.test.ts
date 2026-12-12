import { describe, expect, it } from "vitest";
import {
  HttpQuantEngineClient,
  validateQuantProposalResponse,
} from "@/lib/quant/client";
import { mandateAdapter } from "@/lib/adapters";
import type { QuantProposalApiPayload } from "@/lib/quant/types";

describe("Quant Engine Client & Advisory Proposal Validation", () => {
  const vault = mandateAdapter.getVaultById("vault-ada-usdm-01")!;
  const nowMs = mandateAdapter.referenceNowMs;
  const threadNftUnit = `${vault.threadNftPolicy}${vault.threadNftName}`;

  const validPayload: QuantProposalApiPayload = {
    abiVersion: "m04-v1",
    advisoryOnly: true,
    decision: "PROPOSE",
    observationCount: 42,
    vaultRef: vault.vaultRef,
    threadNftUnit,
    generatedAtMs: nowMs - 5_000,
    intent: {
      vault_ref: vault.vaultRef,
      expected_nonce: vault.datum.nonce,
      policy_version: vault.datum.policy_version,
      oracle_ref: { transaction_id: "oracle_tx_1", output_index: 0 },
      oracle_sequence: vault.oracleDatum.sequence,
      offer: vault.offerAsset.id,
      ask: vault.askAsset.id,
      offered_atoms: "120000000",
      min_out_atoms: "77457600",
      order_expires_at_ms: nowMs + 600_000,
      expires_at_ms: nowMs + 60_000,
    },
  };

  it("accepts a valid advisory proposal meeting all M01/M04 invariants", () => {
    const res = validateQuantProposalResponse(validPayload, vault, nowMs);
    expect(res.decision).toBe("PROPOSE");
    expect(res.advisoryOnly).toBe(true);
    expect(res.validationErrors).toHaveLength(0);
  });

  it("enforces HOLD / INSUFFICIENT_HISTORY when observationCount < 30", () => {
    const holdRes = validateQuantProposalResponse(
      {
        ...validPayload,
        decision: "HOLD",
        observationCount: 29,
        intent: null,
      },
      vault,
      nowMs
    );
    expect(holdRes.decision).toBe("HOLD");
    expect(holdRes.reason).toMatch(/HOLD \/ INSUFFICIENT_HISTORY/i);

    const illegalPropose = validateQuantProposalResponse(
      {
        ...validPayload,
        decision: "PROPOSE",
        observationCount: 29,
      },
      vault,
      nowMs
    );
    expect(illegalPropose.decision).toBe("REJECTED");
    expect(illegalPropose.validationErrors.join(" ")).toMatch(
      /INSUFFICIENT_HISTORY/i
    );
  });

  it("rejects incompatible ABI, Thread NFT mismatch, nonce mismatch, expired intent, and slippage breach", () => {
    const bad = validateQuantProposalResponse(
      {
        ...validPayload,
        abiVersion: "m04-v99",
        advisoryOnly: false,
        threadNftUnit: "deadbeef",
        vaultRef: { transaction_id: "wrong_tx", output_index: 1 },
        intent: {
          ...validPayload.intent!,
          expected_nonce: 999,
          policy_version: 999,
          expires_at_ms: nowMs - 10,
          min_out_atoms: "77220000", // below 77,457,600 M01 ceiling
        },
      },
      vault,
      nowMs
    );

    expect(bad.decision).toBe("REJECTED");
    expect(bad.validationErrors.length).toBeGreaterThanOrEqual(7);
  });

  it("keeps authenticated-data HOLD reasons and rejects incompatible HOLD payloads", () => {
    const hold = {
      ...validPayload, observationCount: 0, decision: "HOLD", intent: null,
      holdReason: "UNAUTHENTICATED_DATA",
    } as const;
    expect(validateQuantProposalResponse(hold, vault, nowMs).reason).toContain("UNAUTHENTICATED_DATA");
    expect(validateQuantProposalResponse({ ...hold, abiVersion: "m04-v99" }, vault, nowMs).decision)
      .toBe("REJECTED");
  });

  it("reports explicit UNAVAILABLE when Quant API backend is unreachable", async () => {
    const offlineFetch = (() =>
      Promise.reject(new Error("network down"))) as unknown as typeof fetch;
    const client = new HttpQuantEngineClient(offlineFetch);

    const health = await client.getHealth();
    expect(health.status).toBe("UNAVAILABLE");

    const backtest = await client.runBacktest({
      pair: "ADA/USDM",
      lookbackDays: 30,
      driftThresholdBps: 150,
    });
    expect(backtest.status).toBe("UNAVAILABLE");
    expect(backtest.advisoryOnly).toBe(true);
  });
});
