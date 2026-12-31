import {
  applyParamsToScript,
  deserializeDatum,
  mConStr0,
  mConStr2,
  resolveScriptHash,
  serializePlutusScript,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import type { VaultPolicy } from "./builders.js";
import type { OracleFormat } from "./minswap-adapter.js";

export const MAX_ORACLE_RATIONAL = 1_000_000_000_000_000_000n;
export const CHARLI3_PRICE_SCALE = 1_000_000n;

export type FeedObservation = Pick<VaultPolicy["oracle"],
  "offer" | "ask" | "offerDecimals" | "askDecimals"
> & {
  numerator: bigint;
  denominator: bigint;
  observedAtMs: bigint;
  sequence: bigint;
};

export type Charli3FeedObservation = {
  priceRaw: bigint;
  createdAtMs: bigint;
  expiryMs: bigint;
  /** True for Preprod legacy/ODV SharedData wrapped format: `Constr(0, [Constr(2, [Map { ... }])])`. */
  wrapped?: boolean;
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

export function validateCharli3Observation(obs: Charli3FeedObservation): void {
  if (obs.priceRaw <= 0n || obs.priceRaw > MAX_ORACLE_RATIONAL) {
    throw new Error("Charli3 priceRaw must be in (0, 10^18]");
  }
  if (obs.createdAtMs < 0n) {
    throw new Error("Charli3 createdAtMs must be non-negative");
  }
  if (obs.expiryMs < obs.createdAtMs) {
    throw new Error("Charli3 expiryMs must be >= createdAtMs");
  }
}

/**
 * Serialize a native Charli3 `OracleFeed` datum:
 * - Direct: `Constr(0, [Map { 0: price_raw, 1: created_ms, 2: expiry_ms }])`
 * - Wrapped: `Constr(0, [Constr(2, [Map { 0: price_raw, 1: created_ms, 2: expiry_ms }])])`
 */
export function charli3FeedData(obs: Charli3FeedObservation) {
  validateCharli3Observation(obs);
  const priceMap = new Map<bigint, bigint>([
    [0n, obs.priceRaw],
    [1n, obs.createdAtMs],
    [2n, obs.expiryMs],
  ]);
  return obs.wrapped ? mConStr0([mConStr2([priceMap])]) : mConStr0([priceMap]);
}

/** Convert a Charli3 observation into a reduced `FeedObservation` matching on-chain `oracle.ak`. */
export function charli3ToFeedObservation(
  obs: Charli3FeedObservation,
  config: Pick<VaultPolicy["oracle"], "offer" | "ask" | "offerDecimals" | "askDecimals">,
): FeedObservation {
  validateCharli3Observation(obs);
  const divisor = bigintGcd(obs.priceRaw, CHARLI3_PRICE_SCALE);
  return {
    offer: config.offer,
    ask: config.ask,
    offerDecimals: config.offerDecimals,
    askDecimals: config.askDecimals,
    numerator: obs.priceRaw / divisor,
    denominator: CHARLI3_PRICE_SCALE / divisor,
    observedAtMs: obs.createdAtMs,
    sequence: obs.createdAtMs,
  };
}

type PlutusJsonNode = {
  constructor?: bigint;
  fields?: PlutusJsonNode[];
  int?: bigint;
  bytes?: string;
  map?: Array<{ k: PlutusJsonNode; v: PlutusJsonNode }>;
};

function mapIntEntry(entries: Array<{ k: PlutusJsonNode; v: PlutusJsonNode }>, key: bigint): bigint {
  const found = entries.find((e) => typeof e.k.int === "bigint" && e.k.int === key);
  if (!found || typeof found.v.int !== "bigint") {
    throw new Error(`Charli3 price map missing integer key ${key}`);
  }
  return found.v.int;
}

/**
 * Parse an oracle UTxO inline datum into a `FeedObservation`, supporting both
 * `MandateFeedV1` and native `Charli3FeedV1` (direct and wrapped) datums.
 */
export function parseOracleUtxoObservation(
  oracleUtxo: UTxO,
  config: Pick<VaultPolicy["oracle"], "offer" | "ask" | "offerDecimals" | "askDecimals">,
  format?: OracleFormat,
): FeedObservation {
  if (!oracleUtxo.output.plutusData) {
    throw new Error("Oracle UTxO requires inline datum");
  }
  const root = deserializeDatum<PlutusJsonNode>(oracleUtxo.output.plutusData);
  const fields = root.fields;
  if (root.constructor !== 0n || !fields || fields.length === 0) {
    throw new Error("Invalid oracle datum constructor");
  }

  const isCharli3 =
    format === "Charli3FeedV1" ||
    (format === undefined && fields.length === 1);

  if (isCharli3) {
    const first = fields[0];
    let entries: Array<{ k: PlutusJsonNode; v: PlutusJsonNode }> | undefined;
    if (Array.isArray(first.map)) {
      entries = first.map;
    } else if (
      first.constructor === 2n &&
      first.fields &&
      first.fields.length > 0 &&
      Array.isArray(first.fields[0].map)
    ) {
      entries = first.fields[0].map;
    }
    if (!entries) {
      throw new Error("Invalid Charli3 OracleFeed datum: expected price map");
    }
    const priceRaw = mapIntEntry(entries, 0n);
    const createdAtMs = mapIntEntry(entries, 1n);
    const expiryMs = mapIntEntry(entries, 2n);
    return charli3ToFeedObservation({ priceRaw, createdAtMs, expiryMs }, config);
  }

  const priceFields = fields[1]?.fields;
  if (!priceFields || priceFields.length < 9) {
    throw new Error("Invalid MandateFeedV1 datum");
  }
  const asInt = (node: PlutusJsonNode) => {
    if (typeof node.int !== "bigint") throw new Error("Expected integer in MandateFeedV1 datum");
    return node.int;
  };
  return {
    offer: config.offer,
    ask: config.ask,
    offerDecimals: asInt(priceFields[3]),
    askDecimals: asInt(priceFields[4]),
    numerator: asInt(priceFields[5]),
    denominator: asInt(priceFields[6]),
    observedAtMs: asInt(priceFields[7]),
    sequence: asInt(priceFields[8]),
  };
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
