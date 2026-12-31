import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deserializeAddress, serializeAddressObj, pubKeyAddress } from "@meshsdk/core";
import { oracleDeployment } from "../src/vault/oracle.js";
import {
  VAULT_ABI_VERSION,
  vaultDeployment,
  type VaultSettingsRef,
} from "../src/vault/builders.js";
import {
  MANDATE_SETTINGS_TOKEN_NAME,
  minswapV2AdapterDeployment,
  vaultSettingsDeployment,
} from "../src/vault/minswap-adapter.js";

function outputReference(value: string) {
  const match = /^([0-9a-f]{64})#(0|[1-9][0-9]{0,4})$/.exec(value);
  if (!match || Number(match[2]) > 65_535) throw new Error("Expected txHash#outputIndex");
  return { txHash: match[1], outputIndex: Number(match[2]) };
}

function isKeyHash(value: string | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{56}$/.test(value);
}

const [vaultRef, oracleRef, oracleUpdater, ownerHash, payout, evidenceDir] = process.argv.slice(2);
if (!payout || !isKeyHash(oracleUpdater) || !isKeyHash(ownerHash)) {
  throw new Error(
    "Usage: derive-preprod <vault-ref> <oracle-ref> <updater-key-hash> <owner-key-hash> <payout> [evidence-dir]",
  );
}
if (!payout.startsWith("addr_test1") || !deserializeAddress(payout).pubKeyHash) {
  throw new Error("Expected a Preprod payment-key payout address");
}
if (vaultRef === oracleRef || oracleUpdater === ownerHash) {
  throw new Error("Use distinct seeds and separate owner and publisher keys");
}

const vaultSeed = outputReference(vaultRef);
const oracleSeed = outputReference(oracleRef);

const settingsSeedEnv = process.env.PREPROD_SETTINGS_SEED?.trim();
const settingsPolicyEnv = process.env.PREPROD_SETTINGS_POLICY_ID?.trim();
const settingsTokenNameEnv =
  process.env.PREPROD_SETTINGS_TOKEN_NAME?.trim() || MANDATE_SETTINGS_TOKEN_NAME;
const settingsAdminHashEnv = process.env.PREPROD_SETTINGS_ADMIN_KEY_HASH?.trim() || ownerHash;

let settingsRef: VaultSettingsRef;
let settingsSeed: ReturnType<typeof outputReference> | null = null;
let settingsAdminHash: string | null = null;
let settingsDep: ReturnType<typeof vaultSettingsDeployment> | null = null;

if (settingsSeedEnv) {
  if (settingsSeedEnv === vaultRef || settingsSeedEnv === oracleRef) {
    throw new Error("PREPROD_SETTINGS_SEED must be distinct from vault and oracle seeds");
  }
  if (!isKeyHash(settingsAdminHashEnv)) {
    throw new Error("PREPROD_SETTINGS_ADMIN_KEY_HASH must be a 56-char hex key hash");
  }
  settingsSeed = outputReference(settingsSeedEnv);
  settingsAdminHash = settingsAdminHashEnv;
  settingsDep = vaultSettingsDeployment(settingsSeed, settingsAdminHash, 0);
  settingsRef = { policyId: settingsDep.policyId, tokenName: settingsDep.name };
} else if (settingsPolicyEnv) {
  if (!isKeyHash(settingsPolicyEnv) || settingsPolicyEnv === "00".repeat(28)) {
    throw new Error("PREPROD_SETTINGS_POLICY_ID must be a non-zero 56-char hex policy ID");
  }
  if (!/^(?:[0-9a-f]{2}){0,32}$/.test(settingsTokenNameEnv)) {
    throw new Error("PREPROD_SETTINGS_TOKEN_NAME must be valid hex (0..32 bytes)");
  }
  settingsRef = { policyId: settingsPolicyEnv, tokenName: settingsTokenNameEnv };
} else {
  throw new Error(
    "Missing Preprod VaultSettings configuration: set PREPROD_SETTINGS_SEED (and optional PREPROD_SETTINGS_ADMIN_KEY_HASH) or PREPROD_SETTINGS_POLICY_ID",
  );
}

const vault = vaultDeployment(vaultSeed, settingsRef, 0);
const oracle = oracleDeployment(oracleSeed, oracleUpdater, 0);
const adapter = minswapV2AdapterDeployment(vault.policyId, vault.name, 0);

if (evidenceDir) {
  const scripts: Array<[string, { script: { code: string } }]> = [
    ["vault", vault],
    ["oracle", oracle],
    ["adapter", adapter],
  ];
  if (settingsDep) {
    scripts.push(["settings", settingsDep]);
  }
  for (const [name, deployment] of scripts) {
    writeFileSync(
      join(evidenceDir, `${name}.plutus`),
      JSON.stringify(
        {
          type: "PlutusScriptV3",
          description: `MANDATE ${name} reference`,
          cborHex: deployment.script.code,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  }
}

console.log(
  JSON.stringify(
    {
      network: "preprod",
      networkMagic: 1,
      abi: { vault: Number(VAULT_ABI_VERSION), oracle: 1 },
      status: "unverified",
      ownerHash,
      payout,
      oracleUpdater,
      oracleUpdaterEnterpriseAddress: serializeAddressObj(pubKeyAddress(oracleUpdater), 0),
      settings: {
        policyId: settingsRef.policyId,
        tokenName: settingsRef.tokenName,
        unit: settingsRef.policyId + settingsRef.tokenName,
        seed: settingsSeed,
        adminHash: settingsAdminHash,
        address: settingsDep?.address ?? null,
      },
      vault: { seed: vaultSeed, address: vault.address, policyId: vault.policyId, unit: vault.unit },
      oracle: {
        seed: oracleSeed,
        address: oracle.address,
        policyId: oracle.policyId,
        unit: oracle.unit,
      },
      referenceScripts: {
        vault: { hash: vault.policyId, version: vault.script.version, outRef: null },
        oracle: { hash: oracle.policyId, version: oracle.script.version, outRef: null },
        adapter: { hash: adapter.policyId, version: adapter.script.version, outRef: null },
        ...(settingsDep
          ? {
              settings: {
                hash: settingsDep.policyId,
                version: settingsDep.script.version,
                outRef: null,
              },
            }
          : {}),
      },
      adapter: {
        address: adapter.address,
        policyId: adapter.policyId,
        scriptHash: adapter.scriptHash,
        label: "MINSWAP V2 ADAPTER",
      },
      transactions: null,
    },
    null,
    2,
  ),
);
