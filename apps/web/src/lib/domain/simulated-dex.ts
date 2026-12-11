/**
 * M03-A Simulated DEX (CPMM) Quote & Settlement Model.
 *
 * Exact 1:1 mirror of `simulatedSwap` in `off-chain/src/vault/simulated-dex.ts`
 * (PR #10 `d007babf4fe86f56860ab245943f3987baf7e124`).
 *
 * IMPORTANT:
 * - Active adapter: `SIMULATED DEX` (test-only key-custodied ADA/native-token CPMM,
 *   fee kept in reserve, default 30 bps in Yaci tests, no on-chain CPMM covenant).
 * - Minswap V2 remains `NO-GO` (incompatible with M02-D vault/escrow continuation).
 */

export const M03_DEX_STATUS = {
  activeAdapter: "SIMULATED DEX" as const,
  minswapV2Status: "NO-GO" as const,
  defaultFeeBps: 30n,
  disclaimer:
    "SIMULATED DEX (M03-A GO): Test-only key-custodied ADA/native-token CPMM (fee kept in reserve, no on-chain CPMM covenant). Minswap V2 remains NO-GO.",
} as const;

export interface SimulatedSwapResult {
  received: bigint;
  nextIn: bigint;
  nextOut: bigint;
}

/**
 * Constant-product market maker (CPMM) swap formula matching
 * `off-chain/src/vault/simulated-dex.ts`:
 *
 *   effective = offered * (10_000n - feeBps)
 *   received  = (reserveOut * effective) / (reserveIn * 10_000n + effective)
 *
 * Throws if any reserve/amount is <= 0n, feeBps is outside [0, 10_000),
 * or received < minimum.
 */
export function simulatedSwap(
  reserveIn: bigint,
  reserveOut: bigint,
  offered: bigint,
  minimum: bigint,
  feeBps: bigint
): SimulatedSwapResult {
  if (reserveIn <= 0n || reserveOut <= 0n || offered <= 0n || minimum <= 0n) {
    throw new Error("Simulated DEX swap inputs must be positive.");
  }
  if (feeBps < 0n || feeBps >= 10_000n) {
    throw new Error("Simulated DEX feeBps must be in [0, 10000).");
  }

  const effective = offered * (10_000n - feeBps);
  const received = (reserveOut * effective) / (reserveIn * 10_000n + effective);

  if (received < minimum) {
    throw new Error(
      `Simulated DEX output ${received.toString()} is below minimum ${minimum.toString()}.`
    );
  }

  return {
    received,
    nextIn: reserveIn + offered,
    nextOut: reserveOut - received,
  };
}

export interface SimulatedQuoteSuccess {
  ok: true;
  adapter: "SIMULATED DEX";
  minswapV2Status: "NO-GO";
  received: bigint;
  nextIn: bigint;
  nextOut: bigint;
  feeBps: bigint;
  meetsMinimum: boolean;
  spotPriceNumerator: bigint;
  spotPriceDenominator: bigint;
}

export interface SimulatedQuoteError {
  ok: false;
  adapter: "SIMULATED DEX";
  minswapV2Status: "NO-GO";
  error: string;
  received?: bigint;
  meetsMinimum: false;
}

export type SimulatedQuoteResult = SimulatedQuoteSuccess | SimulatedQuoteError;

/**
 * Non-throwing quote helper for the Strategy & Transaction Review UI.
 * Computes the exact M03 CPMM output and compares it against `minimum`.
 */
export function quoteSimulatedSwap(params: {
  reserveIn: bigint;
  reserveOut: bigint;
  offered: bigint;
  minimum: bigint;
  feeBps?: bigint;
}): SimulatedQuoteResult {
  const feeBps = params.feeBps ?? M03_DEX_STATUS.defaultFeeBps;
  try {
    const swap = simulatedSwap(
      params.reserveIn,
      params.reserveOut,
      params.offered,
      params.minimum,
      feeBps
    );
    return {
      ok: true,
      adapter: "SIMULATED DEX",
      minswapV2Status: "NO-GO",
      received: swap.received,
      nextIn: swap.nextIn,
      nextOut: swap.nextOut,
      feeBps,
      meetsMinimum: true,
      spotPriceNumerator: params.reserveOut,
      spotPriceDenominator: params.reserveIn,
    };
  } catch (err) {
    // Compute raw received if inputs were valid except minimum check
    let rawReceived: bigint | undefined;
    if (
      params.reserveIn > 0n &&
      params.reserveOut > 0n &&
      params.offered > 0n &&
      feeBps >= 0n &&
      feeBps < 10_000n
    ) {
      const effective = params.offered * (10_000n - feeBps);
      rawReceived =
        (params.reserveOut * effective) /
        (params.reserveIn * 10_000n + effective);
    }
    return {
      ok: false,
      adapter: "SIMULATED DEX",
      minswapV2Status: "NO-GO",
      error: err instanceof Error ? err.message : "Invalid simulated swap.",
      received: rawReceived,
      meetsMinimum: false,
    };
  }
}
