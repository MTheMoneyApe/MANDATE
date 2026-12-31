import { Diagnostics } from "./remote-preprod-diagnostics.js";
import { checkWindow } from "./remote-window.js";
import { readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { TxBuilder } from "@meshsdk/core";
import {
  VAULT_ABI_VERSION,
  vaultDeployment,
  type VaultSettingsRef,
} from "../src/vault/builders.js";
import { oracleDeployment } from "../src/vault/oracle.js";
import {
  MANDATE_SETTINGS_TOKEN_NAME,
  minswapV2AdapterDeployment,
  vaultSettingsDeployment,
} from "../src/vault/minswap-adapter.js";
import { mintInitial, buildReferencePublication } from "./remote-preprod-build.js";
import {
  BlockfrostReader, OgmiosEvaluator, natural, object, paymentKey, protocol, reference, refKey, reserved,
} from "./remote-preprod-provider.js";

function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function isHexHash56(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{56}$/.test(value);
}

function resolveSettingsRef(
  registry: Record<string, unknown>,
  ownerHash: string,
  vaultSeedRef: string,
  oracleSeedRef: string,
): VaultSettingsRef {
  const settingsSeedEnv = process.env.PREPROD_SETTINGS_SEED?.trim();
  const settingsPolicyEnv = process.env.PREPROD_SETTINGS_POLICY_ID?.trim();
  const settingsTokenNameEnv =
    process.env.PREPROD_SETTINGS_TOKEN_NAME?.trim() || MANDATE_SETTINGS_TOKEN_NAME;
  const settingsAdminHash = process.env.PREPROD_SETTINGS_ADMIN_KEY_HASH?.trim() || ownerHash;

  let resolved: VaultSettingsRef;
  if (settingsSeedEnv) {
    if (settingsSeedEnv === vaultSeedRef || settingsSeedEnv === oracleSeedRef) {
      throw new Error("PREPROD_SETTINGS_SEED must be distinct from vault and oracle seeds");
    }
    if (!isHexHash56(settingsAdminHash)) {
      throw new Error("PREPROD_SETTINGS_ADMIN_KEY_HASH must be a 56-char hex key hash");
    }
    const settingsDep = vaultSettingsDeployment(reference(settingsSeedEnv), settingsAdminHash, 0);
    resolved = { policyId: settingsDep.policyId, tokenName: settingsDep.name };
  } else if (settingsPolicyEnv) {
    if (!isHexHash56(settingsPolicyEnv) || settingsPolicyEnv === "00".repeat(28)) {
      throw new Error("PREPROD_SETTINGS_POLICY_ID must be a non-zero 56-char hex policy ID");
    }
    if (!/^(?:[a-f0-9]{2}){0,32}$/.test(settingsTokenNameEnv)) {
      throw new Error("PREPROD_SETTINGS_TOKEN_NAME must be valid hex (0..32 bytes)");
    }
    resolved = { policyId: settingsPolicyEnv, tokenName: settingsTokenNameEnv };
  } else if (registry.settings && typeof registry.settings === "object") {
    const raw = registry.settings as Record<string, unknown>;
    if (!isHexHash56(raw.policyId) || raw.policyId === "00".repeat(28)) {
      throw new Error("Registry settings.policyId must be a non-zero 56-char hex policy ID");
    }
    const tokenName =
      typeof raw.tokenName === "string" && /^(?:[a-f0-9]{2}){0,32}$/.test(raw.tokenName)
        ? raw.tokenName
        : MANDATE_SETTINGS_TOKEN_NAME;
    resolved = { policyId: raw.policyId, tokenName };
  } else {
    throw new Error(
      "Missing Preprod VaultSettings reference: set PREPROD_SETTINGS_SEED (and optional PREPROD_SETTINGS_ADMIN_KEY_HASH) or PREPROD_SETTINGS_POLICY_ID",
    );
  }

  if (registry.settings && typeof registry.settings === "object") {
    const raw = registry.settings as Record<string, unknown>;
    const regTokenName =
      typeof raw.tokenName === "string" ? raw.tokenName : MANDATE_SETTINGS_TOKEN_NAME;
    if (raw.policyId !== resolved.policyId || regTokenName !== resolved.tokenName) {
      throw new Error("Registry settings mismatch with configured VaultSettings reference");
    }
  }
  return resolved;
}

function redactSecrets(message: string): string {
  const secretVars = [
    "DEMETER_BLOCKFROST_API_KEY",
    "DEMETER_OGMIOS_API_KEY",
    "BLOCKFROST_PREPROD_API_KEY",
    "MANDATE_KEEPER_SKEY_CBOR_HEX",
    "MANDATE_KEEPER_MNEMONIC",
  ];
  let output = message;
  for (const key of secretVars) {
    const secret = process.env[key]?.trim();
    if (secret && secret.length >= 4) {
      output = output.split(secret).join("[REDACTED]");
    }
  }
  return output;
}

const diag = new Diagnostics();
const report = (line: string) => writeSync(process.argv[3] === "--diagnostic-fd3" ? 3 : 2, line + "\n");

async function main() {
  const dir = process.argv[2];
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const write = (file: string, value: unknown) =>
    writeFileSync(join(dir, file), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  const reader = new BlockfrostReader(env("DEMETER_BLOCKFROST_API_KEY"), process.env.DEMETER_BLOCKFROST_HEADER);
  diag.enter("RESERVATIONS");
  const vaultSeedEnv = env("PREPROD_VAULT_SEED");
  const oracleSeedEnv = env("PREPROD_ORACLE_SEED");
  const refs = {
    vault: reference(vaultSeedEnv),
    oracle: reference(oracleSeedEnv),
    vaultFunding: reference(env("PREPROD_VAULT_REF_FUNDING")),
    oracleFunding: reference(env("PREPROD_ORACLE_REF_FUNDING")),
    adapterFunding: reference(env("PREPROD_ADAPTER_REF_FUNDING")),
    vaultCollateral: reference(env("PREPROD_VAULT_COLLATERAL")),
    oracleCollateral: reference(env("PREPROD_ORACLE_COLLATERAL")),
  };
  reserved(refs);
  diag.enter("IDENTITIES");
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
  diag.enter("PAYOUT");
  const payout = env("PREPROD_PAYOUT_ADDRESS");
  paymentKey(payout);
  diag.enter("REGISTRY");
  const registry = read("deployment-registry.json");
  if (registry.network !== "preprod" || registry.networkMagic !== 1 ||
      registry.abi?.vault !== Number(VAULT_ABI_VERSION) ||
      registry.ownerHash !== ownerHash || registry.oracleUpdater !== publisherHash || registry.payout !== payout ||
      refKey(registry.vault.seed) !== refKey(refs.vault) || refKey(registry.oracle.seed) !== refKey(refs.oracle)) {
    throw new Error("Unexpected Preprod ABI v4 registry identity");
  }
  const settingsRef = resolveSettingsRef(registry, ownerHash, vaultSeedEnv, oracleSeedEnv);

  async function tip() {
    const value = object(await reader.get("/blocks/latest"));
    const time = natural(value.time, "tip timestamp", 1) * 1000;
    if (typeof value.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash) ||
        Date.now() - time > 300_000 || time > Date.now() + 10_000) throw new Error("Invalid or stale Blockfrost Preprod tip");
    return { hash: value.hash, slot: natural(value.slot, "tip slot"), time, epoch: natural(value.epoch, "tip epoch"),
      height: natural(value.height, "tip height", 1) };
  }
  async function getReserved() {
    diag.mark("OWNER");
    const owners = await reader.utxos(owner, [refs.vault, refs.vaultCollateral]);
    diag.mark("PUBLISHER");
    const publishers = await reader.utxos(publisher, [refs.oracle, refs.oracleCollateral]);
    diag.mark("FUNDING");
    const funds = await reader.utxos(funding, [refs.vaultFunding, refs.oracleFunding, refs.adapterFunding]);
    const groups = [owners, publishers, funds];
    const result = Object.fromEntries(groups.flat().map((entry) => [refKey(entry.input), entry]));
    return Object.fromEntries(Object.entries(refs).map(([name, ref]) => [name, result[refKey(ref)]]));
  }

  const networkStart = performance.now();
  diag.enter("HEALTH");
  if (object(await reader.get("/health")).is_healthy !== true) throw new Error("Blockfrost Preprod health check failed");
  diag.enter("GENESIS");
  await reader.verifyNetwork();
  diag.enter("TIP_START");
  const start = await tip();
  diag.enter("PARAMETERS_FETCH");
  const raw = object(await reader.get(`/epochs/${start.epoch}/parameters`));
  diag.enter("PARAMETERS_PARSE");
  const { measured, ...live } = protocol(raw, start.epoch, () => diag.enter("COST_MODELS"));
  const utxoStart = performance.now();
  diag.enter("UTXOS");
  const utxos = await getReserved();
  const ogmiosStart = performance.now();
  diag.enter("OGMIOS_CONFIG");
  const ogmios = process.env.DEMETER_OGMIOS_API_KEY === undefined
    ? undefined : new OgmiosEvaluator(env("DEMETER_OGMIOS_API_KEY"));
  const evaluator = {
    evaluateTx: (cbor: string) => diag.evaluate(() => (ogmios ?? reader).evaluateTx(cbor)),
  };
  diag.enter("OGMIOS_TIP");
  const ogmiosTip = await ogmios?.verifyTip(reader);
  const builderStart = performance.now();
  diag.enter("BUILDER");
  const builder = new TxBuilder({ network: "preprod", ...live, evaluator });
  diag.enter("SLOT_CLOCK");
  if (builder.timeAt(start.slot) !== start.time) throw new Error("Preprod clock differs from live block timestamp");

  diag.enter("MINT_PLAN");
  const plan = read("mint-plan.json");
  const ready = performance.now();
  report(`M11_REMOTE startupMs=${Math.round(networkStart)} networkMs=${Math.round(utxoStart - networkStart)} utxosMs=${Math.round(ogmiosStart - utxoStart)} ogmiosMs=${Math.round(builderStart - ogmiosStart)} builderMs=${Math.round(ready - builderStart)} remoteTotalMs=${Math.round(ready)}`);
  const { lower, upper } = checkWindow(builder, Date.parse(plan.startUtc), Date.now(), diag, report);

  diag.enter("DEPLOYMENTS");
  const vaultDep = vaultDeployment(refs.vault, settingsRef, 0);
  const deployments = {
    vault: vaultDep,
    oracle: oracleDeployment(refs.oracle, publisherHash, 0),
    adapter: minswapV2AdapterDeployment(vaultDep.policyId, vaultDep.name, 0),
  };
  diag.enter("REGISTRY_HASHES");
  for (const [name, dep] of Object.entries(deployments)) {
    if (dep.policyId !== registry.referenceScripts?.[name]?.hash || dep.policyId !== registry[name]?.policyId ||
        dep.address !== registry[name]?.address) throw new Error(`Registry mismatch: ${name}`);
  }

  const built: Record<string, Awaited<ReturnType<typeof buildReferencePublication>>> = {};
  for (const name of ["vault", "oracle", "adapter"] as const) {
    diag.enter(({ vault: "REF_VAULT", oracle: "REF_ORACLE", adapter: "REF_ESCROW" } as const)[name]);
    built[`${name}-reference`] = await buildReferencePublication(
      builder, utxos[`${name}Funding`], custody, deployments[name].script, lower, lower + 300, diag.mark,
    );
  }
  for (const name of ["oracle", "vault"] as const) {
    diag.enter(name === "oracle" ? "MINT_ORACLE" : "MINT_VAULT");
    diag.mark("ASSET");
    const deployment = deployments[name];
    if (plan[name].asset !== `${deployment.policyId}.${deployment.name}` || registry[name].unit !== deployment.unit) {
      throw new Error(`Mint asset mismatch: ${name}`);
    }
    diag.mark("DATUM");
    const inline = readFileSync(join(dir, `${name}-datum.cbor`)).toString("hex");
    built[`${name}-mint`] = await mintInitial(builder, evaluator, utxos[name], utxos[`${name}Collateral`],
      deployment, BigInt(plan[name].lovelace), inline, lower, upper, diag.mark);
  }

  diag.enter("TIP_END");
  const end = await tip();
  diag.enter("SNAPSHOT");
  if (end.epoch !== start.epoch || end.height < start.height || end.slot < start.slot ||
      (end.height === start.height && end.hash !== start.hash) || builder.timeAt(end.slot) !== end.time) throw new Error("Live snapshot changed");
  diag.enter("WINDOW_END");
  if (end.slot >= upper || builder.slotAt(Date.now()) >= upper) throw new Error("Live snapshot or mint window expired");
  diag.enter("RECHECK");
  const rechecked = await getReserved();
  diag.mark("COMPARE");
  if (JSON.stringify(rechecked) !== JSON.stringify(utxos)) throw new Error("Reserved UTxO set changed");
  diag.enter("WINDOW_RECHECK");
  if (builder.slotAt(Date.now()) >= upper) throw new Error("Mint window expired during recheck");
  diag.enter("EVIDENCE");
  write("live-evidence.json", {
    ...(plan.synthetic === true ? { observationSource: "SYNTHETIC-UNSIGNED-ONLY" } : {}),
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

void main().catch((err) => {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const safeMessage = redactSecrets(rawMessage);
  report(diag.failure());
  if (process.argv[3] !== "--diagnostic-fd3") {
    process.stderr.write(`remote-preprod error: ${safeMessage}\n`);
  }
  process.exitCode = process.argv[3] === "--diagnostic-fd3" ? 78 : 1;
});
