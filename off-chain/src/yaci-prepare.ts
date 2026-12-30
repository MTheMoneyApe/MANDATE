import { deserializeAddress, YaciProvider, type BuiltTx, type UTxO } from "@meshsdk/core";
import { resolveYaciNetwork } from "./yaci-network.js";
import { VaultAdminBuilders } from "./vault/admin.js";
import { vaultDeployment, vaultScriptSource, VaultBuilders, type VaultPolicy, type VaultSettingsRef } from "./vault/builders.js";
import { VaultLifecycleBuilders } from "./vault/lifecycle.js";
import { MinswapV2Adapter } from "./vault/minswap-adapter.js";

type Fields = Record<string, unknown>;

function record(value: unknown): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Fields;
}

function text(value: unknown): string {
  if (typeof value !== "string" || value.length > 200) throw new Error("Expected a text field");
  return value;
}

function hex(value: unknown, length?: number) {
  const result = text(value);
  if (!/^(?:[a-f0-9]{2})*$/.test(result) || (length !== undefined && result.length !== length)) {
    throw new Error("Invalid hex field");
  }
  return result;
}

function uint(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) throw new Error("Expected atomic decimal amount");
  return BigInt(value);
}

function index(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid index or slot");
  return value;
}

function ref(value: unknown): UTxO["input"] {
  const { txHash, outputIndex } = record(value);
  return { txHash: hex(txHash, 64), outputIndex: index(outputIndex) };
}

function asset(value: unknown) {
  const { policy, name } = record(value);
  if (policy === "" && name === "") return { policy, name };
  const assetName = hex(name);
  if (assetName.length > 64) throw new Error("Invalid asset name length");
  return { policy: hex(policy, 56), name: assetName };
}

function policy(value: unknown): VaultPolicy {
  const p = record(value);
  const o = record(p.oracle);
  const updater = record(o.updater);
  if (updater.kind !== "key") throw new Error("The Yaci oracle requires a payment key");
  return {
    oracle: {
      policy: hex(o.policy, 56), name: hex(o.name), script: hex(o.script, 56),
      updater: { kind: updater.kind, hash: hex(updater.hash, 56) },
      offer: asset(o.offer), ask: asset(o.ask),
      offerDecimals: uint(o.offerDecimals), askDecimals: uint(o.askDecimals),
    },
    adapterScript: hex(p.adapterScript, 56), orderScript: hex(p.orderScript ?? p.orderMarkerPolicy, 56),
    maxOracleAgeMs: uint(p.maxOracleAgeMs), maxValidityMs: uint(p.maxValidityMs),
    maxOrderLifetimeMs: uint(p.maxOrderLifetimeMs), maxSlippageBps: uint(p.maxSlippageBps),
    maxTradesPerDay: uint(p.maxTradesPerDay), maxTradeLovelace: uint(p.maxTradeLovelace),
    maxDailyLovelace: uint(p.maxDailyLovelace), maxBatcherFeeLovelace: uint(p.maxBatcherFeeLovelace),
    maxOrderDepositLovelace: uint(p.maxOrderDepositLovelace), minVaultLovelace: uint(p.minVaultLovelace),
    maxTradeBps: uint(p.maxTradeBps), cooldownMs: uint(p.cooldownMs),
  };
}

function paymentAddress(value: unknown) {
  const address = text(value);
  if (!address.startsWith("addr_test1") || !deserializeAddress(address).pubKeyHash) {
    throw new Error("Expected a testnet payment-key address");
  }
  return address;
}

// The server pins transport to a local Yaci instance. The caller supplies only
// public arguments and UTxO locators. The node/indexer and blueprint supply the values.
export async function prepareYaciVault(action: string, value: unknown) {
  const body = record(value);
  const payerAddress = paymentAddress(body.payerAddress);
  const seed = ref(body.seed);
  const settingsRef: VaultSettingsRef = body.settings
    ? { policyId: hex(record(body.settings).policyId, 56), tokenName: hex(record(body.settings).tokenName) }
    : { policyId: "00".repeat(28), tokenName: "" };
  const deployment = vaultDeployment(seed, settingsRef, 0);
  const orderScript = body.orderScript ? hex(body.orderScript, 56) : "cc".repeat(28);
  const liquidityAdapter = new MinswapV2Adapter(deployment.policyId, deployment.name, orderScript, 0);
  const adapter = liquidityAdapter.adapter;
  const url = "http://127.0.0.1:8080/api/v1/";
  const adminUrl = "http://127.0.0.1:10000";
  const provider = new YaciProvider(url, adminUrl);
  // Public testnets are not interchangeable with the ephemeral Yaci ledger.
  const network = await resolveYaciNetwork(provider, 42);

  async function live(address: string, locator: unknown) {
    const { txHash, outputIndex } = ref(locator);
    const utxo = (await provider.fetchAddressUTxOs(address)).find(({ input }) =>
      input.txHash === txHash && input.outputIndex === outputIndex);
    if (!utxo) throw new Error("Referenced output is not live at the expected address");
    return utxo;
  }

  const payer = { getChangeAddress: async () => payerAddress };
  const referenceRequest = body.vaultReference === undefined ? undefined : record(body.vaultReference);
  const reference = referenceRequest
    ? await live(paymentAddress(referenceRequest.address), referenceRequest.ref)
    : undefined;
  const builders = new VaultBuilders(network, provider, payer, reference);
  const admin = new VaultAdminBuilders(network, provider, payer, reference);
  const window = () => {
    const lowerSlot = index(body.lowerSlot);
    const upperSlot = index(body.upperSlot);
    if (upperSlot <= lowerSlot) throw new Error("Invalid validity interval");
    return { lowerSlot, upperSlot };
  };
  let tx: BuiltTx;
  let payout: string | null = null;
  if (action === "CreateVault") {
    const { lowerSlot, upperSlot } = window();
    payout = paymentAddress(body.payout);
    tx = await builders.create(deployment, await live(payerAddress, seed), payout, policy(body.policy),
      { lovelace: uint(body.lovelace) }, lowerSlot, upperSlot);
  } else {
    const input = await live(deployment.address, body.vaultRef);
    switch (action) {
      case "Deposit":
        tx = await builders.deposit(deployment, input, { lovelace: uint(body.lovelace) });
        break;
      case "RegisterAgent":
      case "RotateAgent":
        tx = await admin.setAgent(deployment, input, {
          key: hex(body.agentKey, 56), validUntilMs: uint(body.validUntilMs),
        }, window());
        break;
      case "UpdatePolicy":
        tx = await admin.updatePolicy(deployment, input, policy(body.policy));
        break;
      case "RevokeAgent":
        tx = await admin.revokeAgent(deployment, input);
        break;
      case "EmergencyWithdraw":
        payout = paymentAddress(body.payout);
        tx = await admin.emergencyWithdraw(deployment, input, { payout, amount: { lovelace: uint(body.lovelace) } });
        break;
      case "CloseVault":
        payout = paymentAddress(body.payout);
        tx = await builders.close(deployment, input, payout);
        break;
      case "SubmitRebalance":
      case "SettleRebalance":
      case "CancelRebalance": {
        if (!reference) throw new Error("Escrow actions require a Vault Reference Script");
        // Verify bytes for all three lifecycle actions, even when no admin builder is called.
        vaultScriptSource(deployment, reference);
        const lifecycle = new VaultLifecycleBuilders(network, provider, payer, liquidityAdapter, reference);
        if (action === "SubmitRebalance") {
          const oracle = record(body.oracle);
          const oracleAddress = text(oracle.address);
          if (!oracleAddress.startsWith("addr_test1") || !deserializeAddress(oracleAddress).scriptHash) {
            throw new Error("Expected a testnet oracle script address");
          }
          const settingsRec = record(body.settingsUtxo);
          const settingsAddress = text(settingsRec.address);
          tx = await lifecycle.submit(deployment, input, {
            ...window(),
            settingsUtxo: await live(settingsAddress, settingsRec.ref),
            oracle: await live(oracleAddress, oracle.ref),
            offer: asset(body.offer), ask: asset(body.ask),
            lpAsset: body.lpAsset ? asset(body.lpAsset) : { policy: "dd".repeat(28), name: "" },
            offered: uint(body.offered), minimum: uint(body.minimum),
            deadlineMs: uint(body.deadlineMs), intentExpiryMs: uint(body.intentExpiryMs),
            batcherFeeLovelace: uint(body.batcherFeeLovelace),
            depositLovelace: body.depositLovelace === undefined ? undefined : uint(body.depositLovelace),
            canceller: { kind: "spendScript", scriptHash: adapter.scriptHash },
          });
        } else {
          const locked = await live(adapter.address, body.escrowRef);
          tx = action === "CancelRebalance"
            ? await lifecycle.cancel(deployment, input, locked, window())
            : await lifecycle.settle(deployment, input, locked, window(), uint(body.received));
        }
        break;
      }
      default:
        throw new Error("Unsupported vault action");
    }
  }
  return { tx, deployment, adapter, payout };
}

export { bundledBlueprintSha256 } from "./blueprint.generated.js";
