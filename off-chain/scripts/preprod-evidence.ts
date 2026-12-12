import { readFileSync } from "node:fs";
import { deserializeAddress, getOutputMinLovelace } from "@meshsdk/core";
import { oracleDeployment } from "../src/vault/oracle.js";
import { vaultDeployment } from "../src/vault/builders.js";

type Registry = {
  network: string;
  networkMagic: number;
  ownerHash: string;
  oracleUpdater: string;
  vault: { seed: { txHash: string; outputIndex: number }; policyId: string };
  oracle: { seed: { txHash: string; outputIndex: number }; policyId: string };
};

type Entry = {
  tx_hash: string;
  output_index: number;
  amount: { unit: string; quantity: string }[];
  reference_script_hash?: string | null;
  data_hash?: string | null;
  inline_datum?: string | null;
};

const origin = "https://cardano-preprod.blockfrost.io/api/v0";
const projectId = process.env.BLOCKFROST_PREPROD_PROJECT_ID?.trim();

async function query<T>(path: string): Promise<T> {
  const response = await fetch(origin + path, {
    headers: { project_id: projectId! },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Blockfrost HTTP ${response.status} for ${path}`);
  return await response.json() as T;
}

function address(name: string, credential?: string) {
  const value = process.env[name]?.trim();
  if (!value?.startsWith("addr_test1")) throw new Error(`Set ${name} to a Preprod payment-key address`);
  const { pubKeyHash } = deserializeAddress(value);
  if (!pubKeyHash || (credential && credential !== pubKeyHash)) {
    throw new Error(`Unexpected payment credential for ${name}`);
  }
  return value;
}

async function utxos(at: string): Promise<Entry[]> {
  const rows: Entry[] = [];
  for (let page = 1; page <= 50; page++) {
    const active = await query<Entry[]>(`/addresses/${at}/utxos?count=100&page=${page}`);
    rows.push(...active);
    if (active.length < 100) return rows;
  }
  throw new Error("Address UTxO pagination exceeded 50 pages");
}

async function main() {
  if (!/^preprod[A-Za-z0-9]+$/.test(projectId ?? "")) {
    throw new Error("Set BLOCKFROST_PREPROD_PROJECT_ID for the read-only Preprod query");
  }
  const registry: Registry = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (registry.network !== "preprod" || registry.networkMagic !== 1) throw new Error("Expected a Preprod registry");
  const owner = address("PREPROD_OWNER_ADDRESS", registry.ownerHash);
  const publisher = address("PREPROD_PUBLISHER_ADDRESS", registry.oracleUpdater);
  const custodian = address("PREPROD_REFERENCE_CUSTODIAN");
  const vault = vaultDeployment(registry.vault.seed, 0);
  const oracle = oracleDeployment(registry.oracle.seed, registry.oracleUpdater, 0);
  if (vault.policyId !== registry.vault.policyId || oracle.policyId !== registry.oracle.policyId) {
    throw new Error("Registry script hashes differ from the loaded blueprint");
  }
  const [tip, protocol, ownerUtxos, publisherUtxos] = await Promise.all([
    query<Record<string, unknown>>("/blocks/latest"),
    query<Record<string, unknown>>("/epochs/latest/parameters"),
    utxos(owner),
    utxos(publisher),
  ]);
  if (typeof tip.hash !== "string" || !Number.isSafeInteger(tip.slot)) throw new Error("Incomplete Preprod tip");
  for (const field of [
    "epoch", "coins_per_utxo_size", "max_tx_size", "max_tx_ex_mem", "max_tx_ex_steps",
    "min_fee_a", "min_fee_b", "price_mem", "price_step", "min_fee_ref_script_cost_per_byte",
    "collateral_percent", "max_collateral_inputs",
  ]) {
    const value = protocol[field];
    if ((typeof value !== "string" && typeof value !== "number") ||
        !/^\d+(\.\d+)?$/.test(String(value)) || !Number.isFinite(Number(value))) {
      throw new Error(`Missing or invalid live parameter ${field}`);
    }
  }
  const coinsPerByte = Number(protocol.coins_per_utxo_size);
  if (!Number.isSafeInteger(coinsPerByte) || coinsPerByte <= 0) throw new Error("Invalid coins per UTxO byte");
  const seed = (rows: Entry[], target: Registry["vault"]["seed"]) => rows.find((row) =>
    row.tx_hash === target.txHash && row.output_index === target.outputIndex);
  const vaultSeed = seed(ownerUtxos, registry.vault.seed);
  const oracleSeed = seed(publisherUtxos, registry.oracle.seed);
  if (!vaultSeed || !oracleSeed) throw new Error("At least one seed is absent from the live unspent set");
  const funding = (rows: Entry[], excluded: Entry) => rows.filter((entry) =>
    entry !== excluded && entry.amount.length === 1 && entry.amount[0].unit === "lovelace" &&
    !entry.reference_script_hash && !entry.data_hash && !entry.inline_datum,
  ).map(({ tx_hash, output_index, amount }) => ({
    outRef: `${tx_hash}#${output_index}`, lovelace: amount[0].quantity,
  }));
  const minimum = (referenceScript: typeof vault.script) => getOutputMinLovelace({
    address: custodian, amount: [{ unit: "lovelace", quantity: "0" }], referenceScript,
  }, coinsPerByte).toString();

  console.log(JSON.stringify({
    source: origin,
    observedAt: new Date().toISOString(),
    tip,
    protocol,
    seeds: { vault: vaultSeed, oracle: oracleSeed },
    fundingCandidates: { owner: funding(ownerUtxos, vaultSeed), publisher: funding(publisherUtxos, oracleSeed) },
    referenceOutputMinLovelace: { vault: minimum(vault.script), oracle: minimum(oracle.script) },
  }, null, 2));
}

void main().catch((error: unknown) => {
  // Fetch failures may wrap request options. Report only the error's message.
  console.error(error instanceof Error ? error.message : "Preprod evidence query failed");
  process.exitCode = 1;
});
