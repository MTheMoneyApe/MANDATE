import { createHash } from "node:crypto";
import { readFileSync, readdirSync, lstatSync, constants, openSync, closeSync, fstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { deserializeTx } from "@meshsdk/core-cst";
import { resolveScriptHash, serializePlutusScript, type UTxO } from "@meshsdk/core";
import { verifyEnvelope } from "./witness-fee.js";
import { paymentKey, reference, refKey, reserved } from "./remote-preprod-provider.js";

export const historicalIds = {
  "vault-reference": "8adf9bf832b251ee638d803602c826698f335975dea849aabb1c7fdfddfc019c",
  "oracle-reference": "31497f5d8597f8ead59c4bd6adaad55b8845f6878752bb83a61000b18b094eab",
  "escrow-reference": "20dec41f802af126682c8c9329fc34edd8e3f3f48ccdd249370e7392abf13d16",
  "oracle-mint": "834218db0300942276a5076e9b540fac624cdf9188214edc7e382608a039fa20",
  "vault-mint": "bfc167b468cd16ffe43a558dc3e511f9dd14e1de6d21aa46c881549b3ca4d659",
};
const names = Object.keys(historicalIds) as (keyof typeof historicalIds)[];
const expected = [
  "commit", "plutus.json", "deployment-registry.json", "candidate-registry.json", "live-evidence.json",
  "mint-plan.json", "mint-redeemer.json", "vault-datum.cbor", "oracle-datum.cbor",
  "vault.plutus", "oracle.plutus", "escrow.plutus",
  ...names.flatMap(n => [n + ".unsigned.cbor", n + ".metrics.json"]),
];
function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new Error("Historical evidence mismatch");
}
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

export function readArtifacts(dir: string) {
  requireMatch(lstatSync(dir).isDirectory());
  const files = readdirSync(dir);
  requireMatch(isDeepStrictEqual(files.sort(), [...expected, "evidence.sha256"].sort()));
  function load(name: string) {
    const fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      requireMatch(stat.isFile() && stat.size > 0 && stat.size <= 8_000_000);
      const data = readFileSync(fd);
      requireMatch(data.length === stat.size);
      return data;
    } finally { closeSync(fd); }
  }
  const lines = load("evidence.sha256").toString("utf8").split("\n");
  requireMatch(lines.pop() === "" && lines.length === expected.length);
  const data = new Map<string, Buffer>();
  for (const line of lines) {
    const match = /^([a-f0-9]{64})  \.\/([a-z0-9.-]+)$/.exec(line);
    requireMatch(match && expected.includes(match[2]) && !data.has(match[2]));
    const bytes = load(match[2]);
    requireMatch(sha(bytes) === match[1]);
    data.set(match[2], bytes);
  }
  return data;
}

// Pinned operator observations constrain the historical replay only. Live fees use live parameters.
export function auditArtifacts(data: Map<string, Buffer>, ids = historicalIds) {
  const file = (name: string) => data.get(name)!;
  const json = (name: string) => JSON.parse(file(name).toString("utf8"));
  requireMatch(file("commit").toString() === "65f82c4bfb407763dc37c55a624138c3d4c833b1\n" &&
    sha(file("plutus.json")) === "a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef");
  const live = json("live-evidence.json");
  const plan = json("mint-plan.json");
  const registry = json("deployment-registry.json");
  const candidate = json("candidate-registry.json");
  requireMatch(live.network === "preprod" && live.networkMagic === 1 && live.evaluator === "Demeter Ogmios v6" &&
    live.observationSource === "SYNTHETIC-UNSIGNED-ONLY" && plan.synthetic === true &&
    registry.network === "preprod" && registry.networkMagic === 1 && registry.abi.vault === 3 &&
    registry.status === "unverified" && isDeepStrictEqual(candidate, { ...registry, status: "unsigned-unconfirmed", candidates: ids }));
  const p = live.protocol;
  requireMatch(p.epoch === 331 && p.minFeeA === 44 && p.minFeeB === 155381 &&
    p.priceMem === 0.0577 && p.priceStep === 0.0000721 && p.coinsPerUtxoSize === 4310 &&
    p.collateralPercent === 150 && p.maxTxSize === 16384 && p.maxTxExMem === "17500000" &&
    p.maxTxExSteps === "10000000000" && p.minFeeRefScriptCostPerByte === 15);
  const u: Record<string, UTxO> = live.reservedUtxos;
  reserved(Object.fromEntries(Object.entries(u).map(([k,v]) => [k, reference(refKey(v.input))])));
  requireMatch(paymentKey(u.vault.output.address) === registry.ownerHash &&
    paymentKey(u.oracle.output.address) === registry.oracleUpdater && registry.ownerHash !== registry.oracleUpdater &&
    u.vaultFunding.output.address === u.oracleFunding.output.address &&
    u.vaultFunding.output.address === u.escrowFunding.output.address);
  const validity = live.validity;
  requireMatch(plan.startUtc === validity.observedAt && validity.mintUpper === validity.lower + 60 &&
    validity.referenceUpper === validity.lower + 300);
  let custody: string | undefined;
  return names.map(name => {
    const [role, kind] = name.split("-");
    const mint = kind === "mint";
    const hex = file(name + ".unsigned.cbor").toString("hex");
    const result = verifyEnvelope(hex, p, u[mint ? role : role + "Funding"], mint ? u[role + "Collateral"] : undefined);
    const tx = deserializeTx(hex);
    const body = tx.body();
    const out = body.outputs()[0];
    const dep = registry[role];
    const script = json(role + ".plutus");
    const v3 = { version: "V3" as const, code: script.cborHex };
    requireMatch(result.txId === ids[name] && body.validityStartInterval() === validity.lower &&
      body.ttl() === (mint ? validity.mintUpper : validity.referenceUpper) &&
      script.type === "PlutusScriptV3" && resolveScriptHash(v3.code, "V3") === dep.policyId &&
      serializePlutusScript(v3, undefined, 0).address === dep.address &&
      registry.referenceScripts[role].hash === dep.policyId && registry.referenceScripts[role].outRef === null);
    if (mint) {
      requireMatch(isDeepStrictEqual(dep.seed, u[role].input) && dep.unit === plan[role].asset.replace(".", "") &&
        [...body.mint()!.keys()][0] === dep.unit && out.address().toBech32() === dep.address &&
        String(out.amount().coin()) === plan[role].lovelace &&
        out.datum()?.asInlineData()?.toCbor() === file(role + "-datum.cbor").toString("hex") &&
        isDeepStrictEqual(json("mint-redeemer.json"), { constructor: 0, fields: [] }) &&
        tx.witnessSet().redeemers()!.values()[0].data().toCbor() === "d87980");
    } else {
      const destination = out.address().toBech32();
      custody ??= destination;
      requireMatch(destination === custody && paymentKey(destination) !== paymentKey(u.vaultFunding.output.address)
        && out.scriptRef()?.hash() === dep.policyId);
    }
    const { witnessCount, witnessBytes, serializedBytes, minimumFeeLovelace, surplusLovelace, ...original } = result;
    const metrics = json(name + ".metrics.json");
    const evaluation = mint ? { finalEvaluation: { mem: Number(result.memory), steps: Number(result.steps) } } : {};
    requireMatch(isDeepStrictEqual(metrics, { ...original, ...evaluation }));
    return { name, ...original, witnessCount, witnessBytes, serializedBytes, minimumFeeLovelace, surplusLovelace };
  });
}
