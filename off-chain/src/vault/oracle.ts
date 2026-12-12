import {
  applyParamsToScript, mConStr0, resolveScriptHash, serializePlutusScript,
  stringToHex, type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import type { VaultPolicy } from "./builders.js";

export type FeedObservation = Pick<VaultPolicy["oracle"],
  "offer" | "ask" | "offerDecimals" | "askDecimals"
> & {
  numerator: bigint;
  denominator: bigint;
  observedAtMs: bigint;
  sequence: bigint;
};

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
  return mConStr0([updater, mConStr0([
    1n,
    mConStr0([price.offer.policy, price.offer.name]),
    mConStr0([price.ask.policy, price.ask.name]),
    price.offerDecimals, price.askDecimals, price.numerator, price.denominator,
    price.observedAtMs, price.sequence,
  ])]);
}
