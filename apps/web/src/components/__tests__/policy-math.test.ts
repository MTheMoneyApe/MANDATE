import { describe, expect, it } from "vitest";
import {
  computeMandatoryMinOutAtoms,
  isOracleFresh,
  validateVaultPolicy,
} from "@/lib/domain/policy-math";

describe("M01 policy-math", () => {
  it("matches the canonical M01_VAULT_SPEC.md 6-decimal ceiling vector", () => {
    // 120 tADA * (163/250) * 0.99 = 77.4576 -> 77_457_600 atoms at 6 decimals
    const minOut = computeMandatoryMinOutAtoms({
      offeredAtoms: 120_000_000n,
      oracleNumerator: 163n,
      oracleDenominator: 250n,
      offerDecimals: 6,
      askDecimals: 6,
      slippageBps: 100,
    });
    expect(minOut).toBe(77_457_600n);
  });

  it("rounds upward (ceil) for 2-decimal quote asset as specified in M01", () => {
    // 120 tADA * (163/250) * 0.99 = 77.4576 -> ceil at 2 decimals = 7_746 atoms (77.46)
    const minOut = computeMandatoryMinOutAtoms({
      offeredAtoms: 120_000_000n,
      oracleNumerator: 163n,
      oracleDenominator: 250n,
      offerDecimals: 6,
      askDecimals: 2,
      slippageBps: 100,
    });
    expect(minOut).toBe(7_746n);
  });

  it("detects stale and future oracle timestamps", () => {
    const now = 1_796_925_600_000;
    expect(isOracleFresh({ observed_at_ms: now - 30_000 }, 120_000, now).fresh).toBe(true);
    expect(isOracleFresh({ observed_at_ms: now - 120_001 }, 120_000, now).fresh).toBe(false);
    expect(isOracleFresh({ observed_at_ms: now + 1_000 }, 120_000, now).fresh).toBe(false);
  });

  it("rejects invalid policy bounds", () => {
    const errors = validateVaultPolicy({
      maxSlippageBps: 10_000,
      maxTradesPerDay: 0,
      maxTradeLovelace: 20_000_000_000n,
      maxDailyLovelace: 10_000_000_000n,
      maxOracleAgeMs: 1_000,
      maxOrderLifetimeMs: 10_000,
      maxBatcherFeeLovelace: 0n,
      maxOrderDepositLovelace: 1_000_000n,
      minVaultLovelace: 1_000_000n,
    });
    expect(errors.length).toBeGreaterThanOrEqual(7);
  });
});
