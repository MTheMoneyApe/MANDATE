import type { OracleDatum, VaultDatum, VaultPolicy } from "@/lib/types/m01";

/**
 * Exact M01 slippage minimum output calculation (docs/M01_VAULT_SPEC.md):
 *
 *   n = offered_atoms * num * 10^ask_decimals * (10_000 - slippage_bps)
 *   d = den * 10^offer_decimals * 10_000
 *   mandatory_min_out_atoms = ceil(n / d) = (n + d - 1) / d
 *
 * Uses BigInt exclusively so intermediate thresholds are never truncated.
 */
export function computeMandatoryMinOutAtoms(params: {
  offeredAtoms: bigint;
  oracleNumerator: bigint;
  oracleDenominator: bigint;
  offerDecimals: number;
  askDecimals: number;
  slippageBps: number;
}): bigint {
  const {
    offeredAtoms,
    oracleNumerator,
    oracleDenominator,
    offerDecimals,
    askDecimals,
    slippageBps,
  } = params;

  if (offeredAtoms <= 0n) {
    throw new Error("offeredAtoms must be positive");
  }
  if (oracleNumerator <= 0n || oracleDenominator <= 0n) {
    throw new Error("Oracle rational price must be strictly positive");
  }
  if (slippageBps < 0 || slippageBps >= 10_000) {
    throw new Error("slippageBps must be within [0, 9999]");
  }
  if (
    offerDecimals < 0 ||
    offerDecimals > 18 ||
    askDecimals < 0 ||
    askDecimals > 18
  ) {
    throw new Error("Decimals must be integer within [0, 18]");
  }

  const askScale = 10n ** BigInt(askDecimals);
  const offerScale = 10n ** BigInt(offerDecimals);
  const bpsComplement = BigInt(10_000 - slippageBps);

  const n = offeredAtoms * oracleNumerator * askScale * bpsComplement;
  const d = oracleDenominator * offerScale * 10_000n;

  return (n + d - 1n) / d;
}

/**
 * Checks whether an oracle observation is fresh for a given evaluation time
 * according to M01: observed_at_ms <= nowMs and (nowMs - observed_at_ms) <= max_oracle_age_ms.
 */
export function isOracleFresh(
  oracle: Pick<OracleDatum, "observed_at_ms">,
  maxOracleAgeMs: number,
  nowMs: number
): { fresh: boolean; ageMs: number; reason?: string } {
  const ageMs = nowMs - oracle.observed_at_ms;
  if (ageMs < 0) {
    return {
      fresh: false,
      ageMs,
      reason: "Oracle timestamp is in the future relative to validity interval.",
    };
  }
  if (ageMs > maxOracleAgeMs) {
    return {
      fresh: false,
      ageMs,
      reason: `Oracle observation age (${Math.round(ageMs / 1000)}s) exceeds max_oracle_age_ms (${Math.round(maxOracleAgeMs / 1000)}s).`,
    };
  }
  return { fresh: true, ageMs };
}

export interface PolicyValidationError {
  field: keyof VaultPolicy | "agent" | "pair";
  message: string;
}

/**
 * Validates VaultPolicy bounds against M01 invariants before previewing CreateVault / UpdatePolicy.
 */
export function validateVaultPolicy(policy: {
  maxSlippageBps: number;
  maxTradesPerDay: number;
  maxTradeLovelace: bigint;
  maxDailyLovelace: bigint;
  maxOracleAgeMs: number;
  maxOrderLifetimeMs: number;
  maxBatcherFeeLovelace: bigint;
  maxOrderDepositLovelace: bigint;
  minVaultLovelace: bigint;
  maxTradeBps?: number;
  cooldownMs?: number;
}): PolicyValidationError[] {
  const errors: PolicyValidationError[] = [];

  if (policy.maxSlippageBps < 0 || policy.maxSlippageBps >= 10_000) {
    errors.push({
      field: "max_slippage_bps",
      message: "Max slippage must be between 0 and 9,999 bps.",
    });
  }
  if (policy.maxTradesPerDay <= 0 || policy.maxTradesPerDay > 100) {
    errors.push({
      field: "max_trades_per_day",
      message: "Daily trade allowance must be between 1 and 100.",
    });
  }
  if (policy.maxTradeLovelace <= 0n) {
    errors.push({
      field: "max_trade_lovelace",
      message: "Max per-order notional must be positive.",
    });
  }
  if (policy.maxDailyLovelace < policy.maxTradeLovelace) {
    errors.push({
      field: "max_daily_lovelace",
      message: "Daily capital budget must be >= max per-order notional.",
    });
  }
  if (policy.maxOracleAgeMs < 10_000) {
    errors.push({
      field: "max_oracle_age_ms",
      message: "Max oracle age must be at least 10 seconds (10,000 ms).",
    });
  }
  if (policy.maxOrderLifetimeMs < 60_000) {
    errors.push({
      field: "max_order_lifetime_ms",
      message: "Max order lifetime must be at least 60 seconds (60,000 ms).",
    });
  }
  if (policy.maxBatcherFeeLovelace <= 0n) {
    errors.push({
      field: "max_batcher_fee_lovelace",
      message: "Batcher fee cap must be positive.",
    });
  }
  if (policy.maxOrderDepositLovelace < 1_500_000n) {
    errors.push({
      field: "max_order_deposit_lovelace",
      message: "Order deposit cap must cover Cardano min-UTxO (>= 1.5 ADA).",
    });
  }
  if (policy.minVaultLovelace < 2_000_000n) {
    errors.push({
      field: "min_vault_lovelace",
      message: "Minimum vault reserve must be >= 2 ADA (2,000,000 lovelace).",
    });
  }
  if (
    policy.maxTradeBps !== undefined &&
    (!Number.isInteger(policy.maxTradeBps) ||
      policy.maxTradeBps < 1 ||
      policy.maxTradeBps > 10_000)
  ) {
    errors.push({
      field: "max_trade_bps",
      message: "ABI v3 max_trade_bps must be an integer in [1, 10000].",
    });
  }
  if (
    policy.cooldownMs !== undefined &&
    (!Number.isInteger(policy.cooldownMs) || policy.cooldownMs < 0)
  ) {
    errors.push({
      field: "cooldown_ms",
      message: "ABI v3 cooldown_ms must be a non-negative integer.",
    });
  }

  return errors;
}

export function getBudgetUtilizationPct(datum: VaultDatum): number {
  const used = BigInt(datum.lovelace_used);
  const max = BigInt(datum.policy.max_daily_lovelace);
  if (max <= 0n) return 100;
  const pct = Number((used * 10_000n) / max) / 100;
  return Math.min(100, Math.max(0, pct));
}

export function getAvailableDailyLovelace(datum: VaultDatum): bigint {
  const used = BigInt(datum.lovelace_used);
  const max = BigInt(datum.policy.max_daily_lovelace);
  return max > used ? max - used : 0n;
}

export function getRemainingTrades(datum: VaultDatum): number {
  return Math.max(0, datum.policy.max_trades_per_day - datum.trades_used);
}

/**
 * Computes remaining persistent cooldown in ms from ABI v3 `VaultDatum.last_execution_end_ms`.
 * Per PR #8 (`docs/M02_CHECKPOINT_C.md`): `L >= last_execution_end_ms + cooldown_ms`.
 */
export function getRemainingCooldownMs(
  datum: Pick<VaultDatum, "last_execution_end_ms" | "policy">,
  nowMs: number
): number {
  if (datum.last_execution_end_ms === null || datum.policy.cooldown_ms <= 0) {
    return 0;
  }
  const unlocksAt = datum.last_execution_end_ms + datum.policy.cooldown_ms;
  return Math.max(0, unlocksAt - nowMs);
}
