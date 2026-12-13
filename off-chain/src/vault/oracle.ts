import {
  applyParamsToScript, mConStr0, resolveScriptHash, serializePlutusScript,
  stringToHex, type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import type { VaultPolicy } from "./builders.js";

export const MAX_ORACLE_RATIONAL = 1_000_000_000_000_000_000n;

export type FeedObservation = Pick<VaultPolicy["oracle"],
  "offer" | "ask" | "offerDecimals" | "askDecimals"
> & {
  numerator: bigint;
  denominator: bigint;
  observedAtMs: bigint;
  sequence: bigint;
};

export function bigintGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function validateFeedObservation(price: FeedObservation): void {
  if (price.numerator <= 0n || price.numerator > MAX_ORACLE_RATIONAL) {
    throw new Error("Oracle numerator must be in (0, 10^18]");
  }
  if (price.denominator <= 0n || price.denominator > MAX_ORACLE_RATIONAL) {
    throw new Error("Oracle denominator must be in (0, 10^18]");
  }
  if (bigintGcd(price.numerator, price.denominator) !== 1n) {
    throw new Error("Oracle rational price must be reduced (gcd(numerator, denominator) == 1)");
  }
  if (price.observedAtMs < 0n || price.sequence < 0n) {
    throw new Error("Oracle observedAtMs and sequence must be non-negative");
  }
}

/**
 * Exact integer/rational ceil quote matching on-chain `oracle.ceil_quote`:
 * ceil(offer_atoms * numerator * 10^ask_decimals * (10000 - slippage_bps) / (denominator * 10^offer_decimals * 10000))
 */
export function ceilQuote(
  offerAtoms: bigint,
  price: FeedObservation,
  slippageBps: bigint,
): bigint {
  if (offerAtoms <= 0n) throw new Error("offerAtoms must be positive");
  validateFeedObservation(price);
  if (slippageBps < 0n || slippageBps >= 10_000n) {
    throw new Error("slippageBps must be in [0, 10000)");
  }
  const numerator =
    offerAtoms *
    price.numerator *
    10n ** price.askDecimals *
    (10_000n - slippageBps);
  const denominator =
    price.denominator * 10n ** price.offerDecimals * 10_000n;
  return (numerator + denominator - 1n) / denominator;
}

export function oracleDeployment(seed: UTxO["input"], updater: string, networkId: 0 | 1) {
  const template = bundledBlueprint?.validators.find(({ title }) =>
    title === "oracle_feed.oracle_feed.mint",
  );
  if (!template) throw new Error("Build the Oracle Feed CIP-57 blueprint first");
  const code = applyParamsToScript(template.compiledCode, [
    mConStr0([seed.txHash, BigInt(seed.outputIndex)]), updater,
  ]);
  const script = { code, version: "V3" } as const;
  const policyId = resolveScriptHash(code, script.version);
  const name = stringToHex("MANDATE_ORACLE_V1");
  const { address } = serializePlutusScript(script, undefined, networkId);
  return { script, policyId, name, unit: policyId + name, address };
}

export function oracleFeedData(updater: string, price: FeedObservation) {
  validateFeedObservation(price);
  return mConStr0([updater, mConStr0([
    1n,
    mConStr0([price.offer.policy, price.offer.name]),
    mConStr0([price.ask.policy, price.ask.name]),
    price.offerDecimals, price.askDecimals, price.numerator, price.denominator,
    price.observedAtMs, price.sequence,
  ])]);
}
