import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TxBuilder } from "@meshsdk/core";
import { vaultDeployment } from "../src/vault/builders.js";
import { oracleDeployment } from "../src/vault/oracle.js";
import { escrowDeployment } from "../src/vault/lifecycle.js";
import { mintInitial, buildReferencePublication } from "./remote-preprod-build.js";
import {
  BlockfrostReader, OgmiosEvaluator, ProviderError, natural, object, paymentKey, protocol, reference, refKey, reserved,
} from "./remote-preprod-provider.js";

function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function main() {
  const dir = process.argv[2];
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const write = (file: string, value: unknown) =>
    writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  const reader = new BlockfrostReader(env("DEMETER_BLOCKFROST_API_KEY"), process.env.DEMETER_BLOCKFROST_HEADER);
  const refs = {
    vault: reference(env("PREPROD_VAULT_SEED")),
    oracle: reference(env("PREPROD_ORACLE_SEED")),
    vaultFunding: reference(env("PREPROD_VAULT_REF_FUNDING")),
    oracleFunding: reference(env("PREPROD_ORACLE_REF_FUNDING")),
    escrowFunding: reference(env("PREPROD_ESCROW_REF_FUNDING")),
    vaultCollateral: reference(env("PREPROD_VAULT_COLLATERAL")),
    oracleCollateral: reference(env("PREPROD_ORACLE_COLLATERAL")),
  };
  reserved(refs);
  const owner = env("PREPROD_OWNER_ADDRESS");
  const publisher = env("PREPROD_PUBLISHER_ADDRESS");
  const custody = env("PREPROD_REFERENCE_CUSTODIAN");
  const funding = env("PREPROD_REF_CHANGE_ADDRESS");
  const ownerHash = env("PREPROD_OWNER_KEY_HASH");
  const publisherHash = env("PREPROD_ORACLE_KEY_HASH");
  if (paymentKey(owner) !== ownerHash || paymentKey(publisher) !== publisherHash ||
      ownerHash === publisherHash || paymentKey(custody) === paymentKey(funding)) {
    throw new Error("Owner, publisher or custody credentials conflict");
  }
  const payout = env("PREPROD_PAYOUT_ADDRESS");
  paymentKey(payout);
  const registry = read("deployment-registry.json");
  if (registry.network !== "preprod" || registry.networkMagic !== 1 || registry.abi?.vault !== 3 ||
      registry.ownerHash !== ownerHash || registry.oracleUpdater !== publisherHash || registry.payout !== payout ||
      refKey(registry.vault.seed) !== refKey(refs.vault) || refKey(registry.oracle.seed) !== refKey(refs.oracle)) {
    throw new Error("Unexpected M07 registry identity");
  }

  async function tip() {
    const value = object(await reader.get("/blocks/latest"));
    const time = natural(value.time, "tip timestamp", 1) * 1000;
    if (typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash) ||
        Date.now() - time > 300_000 || time > Date.now() + 10_000) throw new Error("Invalid or stale Blockfrost Preprod tip");
    return { hash: value.hash, slot: natural(value.slot, "tip slot"), time, epoch: natural(value.epoch, "tip epoch"),
      height: natural(value.height, "tip height", 1) };
  }
  async function getReserved() {
    const groups = [
      await reader.utxos(owner, [refs.vault, refs.vaultCollateral]),
      await reader.utxos(publisher, [refs.oracle, refs.oracleCollateral]),
      await reader.utxos(funding, [refs.vaultFunding, refs.oracleFunding, refs.escrowFunding]),
    ];
    const result = Object.fromEntries(groups.flat().map((entry) => [refKey(entry.input), entry]));
    return Object.fromEntries(Object.entries(refs).map(([name, ref]) => [name, result[refKey(ref)]]));
  }

  if (object(await reader.get("/health")).is_healthy !== true) throw new Error("Blockfrost Preprod health check failed");
  await reader.verifyNetwork();
  const start = await tip();
  const raw = object(await reader.get(`/epochs/${start.epoch}/parameters`));
  const { measured, ...live } = protocol(raw, start.epoch);
  const utxos = await getReserved();
  const ogmios = process.env.DEMETER_OGMIOS_API_KEY === undefined
    ? undefined : new OgmiosEvaluator(env("DEMETER_OGMIOS_API_KEY"));
  const evaluator = ogmios ?? reader;
  const ogmiosTip = await ogmios?.verifyTip(reader);
  const builder = new TxBuilder({ network: "preprod", ...live, evaluator });
  if (builder.timeAt(start.slot) !== start.time) throw new Error("Preprod clock differs from live block timestamp");

  const plan = read("mint-plan.json");
  const observed = Date.parse(plan.startUtc);
  const lower = builder.slotAt(observed);
  const upper = lower + 60;
  const now = builder.slotAt(Date.now());
  if (builder.timeAt(lower) !== observed || lower > now || upper <= now) {
    throw new Error("Observation is outside its 60-slot Preprod mint window");
  }

  const deployments = {
    vault: vaultDeployment(refs.vault, 0), oracle: oracleDeployment(refs.oracle, publisherHash, 0), escrow: escrowDeployment(0),
  };
  for (const [name, dep] of Object.entries(deployments)) {
    if (dep.policyId !== registry.referenceScripts[name].hash || dep.policyId !== registry[name].policyId ||
        dep.address !== registry[name].address) throw new Error(`Registry mismatch: ${name}`);
  }

  const built: Record<string, Awaited<ReturnType<typeof buildReferencePublication>>> = {};
  for (const name of ["vault", "oracle", "escrow"] as const) {
    built[`${name}-reference`] = await buildReferencePublication(
      builder, utxos[`${name}Funding`], custody, deployments[name].script, lower, lower + 300,
    );
  }
  for (const name of ["oracle", "vault"] as const) {
    const deployment = deployments[name];
    if (plan[name].asset !== `${deployment.policyId}.${deployment.name}` || registry[name].unit !== deployment.unit) {
      throw new Error(`Mint asset mismatch: ${name}`);
    }
    const inline = readFileSync(join(dir, `${name}-datum.cbor`)).toString("hex");
    built[`${name}-mint`] = await mintInitial(builder, evaluator, utxos[name], utxos[`${name}Collateral`],
      deployment, BigInt(plan[name].lovelace), inline, lower, upper);
  }

  const end = await tip();
  if (end.epoch !== start.epoch || end.height < start.height || end.slot < start.slot ||
      (end.height === start.height && end.hash !== start.hash) || builder.timeAt(end.slot) !== end.time ||
      end.slot >= upper || builder.slotAt(Date.now()) >= upper) throw new Error("Live snapshot or mint window expired");
  if (JSON.stringify(await getReserved()) !== JSON.stringify(utxos) || builder.slotAt(Date.now()) >= upper) {
    throw new Error("Reserved UTxO set changed or mint window expired");
  }
  write("live-evidence.json", {
    network: "preprod", networkMagic: 1, source: "Demeter Blockfrost Preprod",
    evaluator: ogmios ? "Demeter Ogmios v6" : "Demeter Blockfrost Preprod",
    ogmiosTip, tipStart: start, tipEnd: end, protocol: { ...measured, costModels: live.costModels }, reservedUtxos: utxos,
    validity: { observedAt: plan.startUtc, lower, mintUpper: upper, referenceUpper: lower + 300 },
  });
  const candidates: Record<string, string> = {};
  for (const [name, { cbor, ...result }] of Object.entries(built)) {
    writeFileSync(join(dir, `${name}.unsigned.cbor`), Buffer.from(cbor, "hex"), { flag: "wx" });
    write(`${name}.metrics.json`, result);
    candidates[name] = result.txId;
  }
  write("candidate-registry.json", { ...registry, status: "unsigned-unconfirmed", candidates });
}

void main().catch((error: unknown) => {
  // Avoid inspecting SDK error contexts or rendering a credential-bearing URL.
  console.error(error instanceof ProviderError ? error.message : "Remote Preprod preflight failed");
  process.exitCode = 1;
});
