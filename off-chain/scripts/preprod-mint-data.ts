import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serializeData } from "@meshsdk/core";
import {
  initialVaultData,
  VAULT_ABI_VERSION,
  vaultDeployment,
  type VaultPolicy,
  type VaultSettingsRef,
} from "../src/vault/builders.js";
import { oracleDeployment, oracleFeedData } from "../src/vault/oracle.js";
import {
  MANDATE_SETTINGS_TOKEN_NAME,
  minswapV2AdapterDeployment,
} from "../src/vault/minswap-adapter.js";

const MAX_BOUNDED_BATCHER_FEE_LOVELACE = 10_000_000n;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Record<string, unknown>;
}

function uint(value: unknown): bigint {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value) || BigInt(value) > 2n ** 64n - 1n) {
    throw new Error("Expected an unsigned decimal string within uint64");
  }
  return BigInt(value);
}

function scriptHash(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{56}$/.test(value) || value === "00".repeat(28)) {
    throw new Error(`Invalid ${label}: expected non-zero 56-char hex hash`);
  }
  return value;
}

function asset(value: unknown) {
  const { policy, name } = object(value);
  if (policy === "" && name === "") return { policy, name };
  if (typeof policy !== "string" || !/^[a-f0-9]{56}$/.test(policy) ||
      typeof name !== "string" || !/^(?:[a-f0-9]{2}){0,32}$/.test(name)) {
    throw new Error("Invalid native asset ID");
  }
  return { policy, name };
}

const [directory, configPath, startUtc] = process.argv.slice(2);
const start = Date.parse(startUtc);
if (!Number.isSafeInteger(start) || start < 0 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(startUtc)) {
  throw new Error("Expected an integral UTC timestamp");
}
const registry = JSON.parse(readFileSync(join(directory, "deployment-registry.json"), "utf8"));
if (registry.network !== "preprod" || registry.networkMagic !== 1 || registry.abi?.vault !== Number(VAULT_ABI_VERSION)) {
  throw new Error("Expected the provisional Preprod ABI v4 registry");
}

const rawSettings = object(registry.settings);
const settingsRef: VaultSettingsRef = {
  policyId: scriptHash(rawSettings.policyId, "registry.settings.policyId"),
  tokenName:
    typeof rawSettings.tokenName === "string" && /^(?:[a-f0-9]{2}){0,32}$/.test(rawSettings.tokenName)
      ? rawSettings.tokenName
      : MANDATE_SETTINGS_TOKEN_NAME,
};

const vault = vaultDeployment(registry.vault.seed, settingsRef, 0);
const oracle = oracleDeployment(registry.oracle.seed, registry.oracleUpdater, 0);
const adapter = minswapV2AdapterDeployment(vault.policyId, vault.name, 0);
for (const [name, deployment] of [["vault", vault], ["oracle", oracle], ["adapter", adapter]] as const) {
  if (registry[name]?.policyId !== deployment.policyId || registry[name]?.address !== deployment.address ||
      registry.referenceScripts?.[name]?.hash !== deployment.policyId) throw new Error(`Registry mismatch: ${name}`);
}
if (registry.vault.unit !== vault.unit || registry.oracle.unit !== oracle.unit) throw new Error("Registry NFT mismatch");

const config = object(JSON.parse(readFileSync(configPath, "utf8")));
const feed = object(config.feed);
const offer = asset(feed.offer);
const ask = asset(feed.ask);
const offerDecimals = uint(feed.offerDecimals);
const askDecimals = uint(feed.askDecimals);
const numerator = uint(feed.numerator);
const denominator = uint(feed.denominator);
function gcd(a: bigint, b: bigint): bigint {
  return b === 0n ? a : gcd(b, a % b);
}
if ((!offer.policy) === (!ask.policy) || offerDecimals > 18n || askDecimals > 18n ||
    (!offer.policy && offerDecimals !== 6n) || (!ask.policy && askDecimals !== 6n) ||
    [offer.policy, ask.policy].some((id) =>
      [vault.policyId, oracle.policyId, adapter.policyId, settingsRef.policyId].includes(id),
    ) ||
    !numerator || !denominator || numerator > 10n ** 18n || denominator > 10n ** 18n ||
    gcd(numerator, denominator) !== 1n) throw new Error("Invalid oracle pair, decimals or canonical price");

const limits = object(config.policy);
const orderScript = scriptHash(limits.orderScript ?? config.orderScript, "policy.orderScript");
if ([vault.policyId, oracle.policyId, adapter.policyId, settingsRef.policyId].includes(orderScript)) {
  throw new Error("policy.orderScript must reference an external DEX order validator");
}
const maxBatcherFeeLovelace = uint(limits.maxBatcherFeeLovelace);
if (maxBatcherFeeLovelace <= 0n || maxBatcherFeeLovelace > MAX_BOUNDED_BATCHER_FEE_LOVELACE) {
  throw new Error(
    `policy.maxBatcherFeeLovelace must be in (0, ${MAX_BOUNDED_BATCHER_FEE_LOVELACE}]`,
  );
}

const policy: VaultPolicy = {
  oracle: {
    policy: oracle.policyId, name: oracle.name, script: oracle.policyId,
    updater: { kind: "key", hash: registry.oracleUpdater }, offer, ask, offerDecimals, askDecimals,
  },
  adapterScript: adapter.policyId,
  orderScript,
  maxOracleAgeMs: uint(limits.maxOracleAgeMs), maxValidityMs: uint(limits.maxValidityMs),
  maxOrderLifetimeMs: uint(limits.maxOrderLifetimeMs), maxSlippageBps: uint(limits.maxSlippageBps),
  maxTradesPerDay: uint(limits.maxTradesPerDay), maxTradeLovelace: uint(limits.maxTradeLovelace),
  maxDailyLovelace: uint(limits.maxDailyLovelace),
  maxBatcherFeeLovelace,
  maxOrderDepositLovelace: uint(limits.maxOrderDepositLovelace), minVaultLovelace: uint(limits.minVaultLovelace),
  maxTradeBps: uint(limits.maxTradeBps), cooldownMs: uint(limits.cooldownMs),
};
const oracleLovelace = uint(config.oracleLovelace);
const vaultLovelace = uint(config.vaultLovelace);
const supplyLimit = 45_000_000_000_000_000n;
if (vaultLovelace < policy.minVaultLovelace || !oracleLovelace ||
    vaultLovelace > supplyLimit || oracleLovelace > supplyLimit || policy.maxValidityMs < 60_000n ||
    !policy.minVaultLovelace || !policy.maxTradeLovelace || !policy.maxTradesPerDay ||
    !policy.maxOracleAgeMs || !policy.maxOrderLifetimeMs ||
    policy.maxDailyLovelace < policy.maxTradeLovelace || policy.maxSlippageBps >= 10_000n ||
    policy.maxTradeBps < 1n || policy.maxTradeBps > 10_000n) throw new Error("Invalid vault funding or policy");

const file = (name: string, value: string | Buffer) => writeFileSync(join(directory, name), value, { flag: "wx" });
file("vault-datum.cbor", Buffer.from(serializeData(
  initialVaultData(registry.ownerHash, registry.payout, policy, BigInt(start) / 86_400_000n),
), "hex"));
file("oracle-datum.cbor", Buffer.from(serializeData(oracleFeedData(registry.oracleUpdater, {
  offer, ask, offerDecimals, askDecimals, numerator, denominator, observedAtMs: BigInt(start), sequence: 0n,
})), "hex"));
file("mint-redeemer.json", '{"constructor":0,"fields":[]}\n');
console.log(JSON.stringify({
  ...(process.argv[5] === "--synthetic" ? { synthetic: true } : {}),
  startUtc, vault: { lovelace: vaultLovelace.toString(), asset: `${vault.policyId}.${vault.name}` },
  oracle: { lovelace: oracleLovelace.toString(), asset: `${oracle.policyId}.${oracle.name}` },
}, null, 2));
