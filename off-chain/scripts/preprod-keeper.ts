import { BlockfrostProvider, MeshWallet, TxBuilder } from "@meshsdk/core";

import {
  assertPreprodNetwork,
  assertSubmitAllowed,
  BlockfrostPreprodClient,
  DEFAULT_BLOCKFROST_PREPROD_URL,
  discoverOracleObservation,
  discoverVaultUtxo,
  inspectVaultUtxo,
  runKeeperCycle,
} from "../src/keeper/keeper.js";
import {
  buildCancelRebalanceTx,
  buildSettleRebalanceTx,
  buildSubmitRebalanceTx,
  vaultDeployment,
  type VaultSettingsRef,
} from "../src/vault/builders.js";
import {
  type AssetId,
  MANDATE_SETTINGS_TOKEN_NAME,
  MinswapV2Adapter,
  type OracleFormat,
  vaultSettingsDeployment,
} from "../src/vault/minswap-adapter.js";

function envRequired(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

function parseOutRef(raw: string, label: string) {
  const match = /^([a-f0-9]{64})#(0|[1-9][0-9]{0,4})$/.exec(raw.trim());
  if (!match || Number(match[2]) > 65_535) {
    throw new Error(`Invalid ${label}: expected txHash#outputIndex`);
  }
  return { txHash: match[1], outputIndex: Number(match[2]) };
}

function parseAssetId(raw: string, label: string): AssetId {
  const [policy, name = ""] = raw.trim().split(".");
  if (!/^[a-f0-9]{56}$/.test(policy) || !/^(?:[a-f0-9]{2}){0,32}$/.test(name)) {
    throw new Error(`Invalid ${label}: expected <56-hex-policyId>.<hex-assetName>`);
  }
  return { policy, name };
}

function resolveKeeperSettingsRef(): { ref: VaultSettingsRef; address?: string } {
  const seedEnv = process.env.MANDATE_SETTINGS_SEED?.trim();
  const policyEnv = process.env.MANDATE_SETTINGS_POLICY_ID?.trim();
  const tokenName =
    process.env.MANDATE_SETTINGS_TOKEN_NAME?.trim() || MANDATE_SETTINGS_TOKEN_NAME;
  const addressEnv = process.env.MANDATE_SETTINGS_ADDRESS?.trim();

  if (seedEnv) {
    const adminPkh = envRequired("MANDATE_SETTINGS_ADMIN_KEY_HASH");
    if (!/^[a-f0-9]{56}$/.test(adminPkh)) {
      throw new Error("MANDATE_SETTINGS_ADMIN_KEY_HASH must be a 56-char hex key hash");
    }
    const dep = vaultSettingsDeployment(parseOutRef(seedEnv, "MANDATE_SETTINGS_SEED"), adminPkh, 0);
    return {
      ref: { policyId: dep.policyId, tokenName: dep.name },
      address: addressEnv || dep.address,
    };
  }
  if (!policyEnv || !/^[a-f0-9]{56}$/.test(policyEnv) || policyEnv === "00".repeat(28)) {
    throw new Error(
      "Set MANDATE_SETTINGS_POLICY_ID (non-zero 56-char hex) or MANDATE_SETTINGS_SEED + MANDATE_SETTINGS_ADMIN_KEY_HASH",
    );
  }
  return {
    ref: { policyId: policyEnv, tokenName },
    address: addressEnv || undefined,
  };
}

function parseCliArgs(argv: string[]) {
  let submit = false;
  let pollMs: number | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      submit = false;
    } else if (arg === "--submit") {
      submit = true;
    } else if (arg === "--once") {
      pollMs = null;
    } else if (arg === "--poll-ms") {
      const next = Number(argv[++i]);
      if (!Number.isSafeInteger(next) || next < 5_000) {
        throw new Error("--poll-ms requires an integer >= 5000");
      }
      pollMs = next;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }
  return { submit, dryRun: !submit, pollMs };
}

function redactSecrets(message: string): string {
  const vars = [
    "BLOCKFROST_PREPROD_API_KEY",
    "MANDATE_KEEPER_SKEY_CBOR_HEX",
    "MANDATE_KEEPER_MNEMONIC",
  ];
  let out = message;
  for (const key of vars) {
    const val = process.env[key]?.trim();
    if (val && val.length >= 4) {
      out = out.split(val).join("[REDACTED]");
    }
  }
  return out;
}

function stringifyReport(value: unknown): string {
  return JSON.stringify(
    value,
    (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    2,
  );
}

async function createSubmitWallet(apiKey: string): Promise<{
  wallet: MeshWallet;
  provider: BlockfrostProvider;
}> {
  const provider = new BlockfrostProvider(apiKey);
  const mnemonic = process.env.MANDATE_KEEPER_MNEMONIC?.trim();
  const skeyCbor = process.env.MANDATE_KEEPER_SKEY_CBOR_HEX?.trim();

  const wallet = mnemonic
    ? new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: mnemonic.split(/\s+/) },
      })
    : new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "cli", payment: skeyCbor! },
      });
  await wallet.init();
  return { wallet, provider };
}

async function executeCycle(submit: boolean) {
  const network = process.env.MANDATE_PREPROD_NETWORK?.trim() || "preprod";
  assertPreprodNetwork(network);

  const apiKey = envRequired("BLOCKFROST_PREPROD_API_KEY");
  const baseUrl = process.env.BLOCKFROST_PREPROD_URL?.trim() || DEFAULT_BLOCKFROST_PREPROD_URL;
  const hasSigningKey = Boolean(
    process.env.MANDATE_KEEPER_MNEMONIC?.trim() || process.env.MANDATE_KEEPER_SKEY_CBOR_HEX?.trim(),
  );

  assertSubmitAllowed({
    submit,
    submitEnv: process.env.MANDATE_KEEPER_SUBMIT,
    network,
    apiKey,
    hasSigningKey,
  });

  const vaultSeed = parseOutRef(envRequired("MANDATE_VAULT_SEED"), "MANDATE_VAULT_SEED");
  const { ref: settingsRef, address: settingsAddress } = resolveKeeperSettingsRef();
  const oracleAddress = envRequired("MANDATE_ORACLE_ADDRESS");
  const oracleFormat = (process.env.MANDATE_ORACLE_FORMAT?.trim() ||
    "Charli3FeedV1") as OracleFormat;
  if (oracleFormat !== "Charli3FeedV1" && oracleFormat !== "MandateFeedV1") {
    throw new Error("MANDATE_ORACLE_FORMAT must be Charli3FeedV1 or MandateFeedV1");
  }
  const quantApiUrl = process.env.MANDATE_QUANT_API_URL?.trim() || undefined;

  const client = new BlockfrostPreprodClient(apiKey, { baseUrl });
  const deployment = vaultDeployment(vaultSeed, settingsRef, 0);

  const report = await runKeeperCycle({
    client,
    deployment,
    oracleAddress,
    oracleFormat,
    quantApiUrl,
    dryRun: !submit,
    network,
  });

  if (!submit || report.decision.action === "HOLD") {
    console.log(stringifyReport(report));
    return;
  }

  // --submit path (Preprod-only, gated by MANDATE_KEEPER_SUBMIT=1 and genesis.network_magic === 1)
  const { wallet, provider } = await createSubmitWallet(apiKey);
  const builder = new TxBuilder({ network: "preprod", provider });
  const vaultUtxos = await client.getAddressUtxos(deployment.address);
  const vaultUtxo = discoverVaultUtxo(deployment, vaultUtxos);
  if (!vaultUtxo) throw new Error("Vault UTxO disappeared before transaction build");
  const vault = inspectVaultUtxo(deployment, vaultUtxo);

  const adapter = new MinswapV2Adapter(
    deployment.policyId,
    deployment.name,
    vault.policy.orderScript,
    0,
  );
  const lowerSlot = report.tip.slot;
  const upperSlot = lowerSlot + 180;

  let unsignedTxHex: string;
  if (report.decision.action === "SettleRebalance") {
    const built = await buildSettleRebalanceTx({
      builder,
      payer: wallet,
      deployment,
      vaultUtxo,
      adapter,
      adapterUtxos: report.decision.adapterUtxos,
      received: report.decision.received,
      lowerSlot,
      upperSlot,
    });
    unsignedTxHex = built.tx;
  } else if (report.decision.action === "CancelRebalance") {
    const built = await buildCancelRebalanceTx({
      builder,
      payer: wallet,
      deployment,
      vaultUtxo,
      adapter,
      adapterUtxos: report.decision.adapterUtxos,
      requireOwnerSignature: false,
      lowerSlot,
      upperSlot,
    });
    unsignedTxHex = built.tx;
  } else {
    if (!settingsAddress) {
      throw new Error("MANDATE_SETTINGS_ADDRESS is required to build SubmitRebalance");
    }
    const settingsUnit = settingsRef.policyId + settingsRef.tokenName;
    const settingsUtxos = await client.getAddressUtxos(settingsAddress);
    const settingsUtxo = settingsUtxos.find((u) =>
      u.output.amount.some(({ unit, quantity }) => unit === settingsUnit && quantity === "1"),
    );
    if (!settingsUtxo) {
      throw new Error(`VaultSettings UTxO (${settingsUnit}) not found at ${settingsAddress}`);
    }
    const oracleUtxos = await client.getAddressUtxos(oracleAddress);
    const foundOracle = discoverOracleObservation(oracleUtxos, vault.policy, oracleFormat);
    if (!foundOracle) throw new Error("Oracle UTxO disappeared before SubmitRebalance build");

    const lpAsset = parseAssetId(envRequired("MANDATE_MINSWAP_LP_ASSET"), "MANDATE_MINSWAP_LP_ASSET");
    const lifetimeMs =
      report.decision.proposal.orderLifetimeMs ?? vault.policy.maxOrderLifetimeMs;
    const deadlineMs = report.tip.timeMs + lifetimeMs;
    const intentExpiryMs = BigInt(builder.timeAt(upperSlot));

    const built = await buildSubmitRebalanceTx({
      builder,
      payer: wallet,
      deployment,
      vaultUtxo,
      settingsUtxo,
      oracleUtxo: foundOracle.utxo,
      oracleFormat,
      adapter,
      offer: vault.policy.oracle.offer,
      ask: vault.policy.oracle.ask,
      lpAsset,
      offered: report.decision.proposal.amountIn,
      minimum: report.decision.proposal.expectedMinOut,
      deadlineMs,
      intentExpiryMs,
      batcherFeeLovelace: report.decision.proposal.batcherFeeLovelace,
      orderDepositLovelace: report.decision.proposal.orderDepositLovelace,
      canceller: { kind: "spendScript", scriptHash: adapter.adapter.scriptHash },
      lowerSlot,
      upperSlot,
    });
    unsignedTxHex = built.tx;
  }

  const signedTx = await wallet.signTx(unsignedTxHex, true);
  const txHash = await client.submitTx(signedTx);
  console.log(stringifyReport({ ...report, submittedTxHash: txHash }));
}

async function main() {
  const { submit, pollMs } = parseCliArgs(process.argv.slice(2));
  if (pollMs === null) {
    await executeCycle(submit);
    return;
  }
  for (;;) {
    await executeCycle(submit);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

void main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`preprod-keeper error: ${redactSecrets(message)}\n`);
  process.exitCode = 1;
});
