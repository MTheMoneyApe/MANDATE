import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeDatum,
  mConStr,
  mConStr0,
  output,
  pubKeyAddress,
  resolveDataHash,
  resolveScriptRef,
  serializeAddressObj,
  serializeData,
  spend,
  TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { bundledBlueprint } from "../blueprint.generated.js";
import {
  buildCancelRebalanceTx,
  buildSettleRebalanceTx,
  buildSubmitRebalanceTx,
  initialVaultData,
  policyData,
  VAULT_ABI_VERSION,
  vaultDeployment,
  vaultScriptSource,
  type VaultPolicy,
} from "./builders.js";
import { markerName } from "./lifecycle.js";
import {
  authorizationMethodData,
  extraDatumData,
  MinswapV2Adapter,
  minswapOrderDatumData,
  minswapV2AdapterDeployment,
  orderStepData,
  pendingOrderData,
  scriptAddress,
  swapAmountData,
  validateOrderCanceller,
  vaultSettingsData,
  vaultSettingsDatumData,
  vaultSettingsDeployment,
  type VaultSettings,
} from "./minswap-adapter.js";
import {
  ceilQuote,
  charli3FeedData,
  charli3ToFeedObservation,
  oracleDeployment,
  oracleFeedData,
  parseOracleUtxoObservation,
  validateFeedObservation,
} from "./oracle.js";

const ownerPkh = "11".repeat(28);
const oracleKey = "22".repeat(28);
const agentPkh = "33".repeat(28);
const orderScriptHash = "cc".repeat(28);
const lpPolicyHash = "dd".repeat(28);
const stakeKeyHash = "55".repeat(28);
const lpAsset = { policy: lpPolicyHash, name: "4c50" };
const settingsRef = { policyId: "aa".repeat(28), tokenName: "4d414e444154455f53455454494e47535f5631" };

const ownerAddress = serializeAddressObj(pubKeyAddress(ownerPkh), 0);
const agentAddress = serializeAddressObj(pubKeyAddress(agentPkh), 0);
const keeperAddress = serializeAddressObj(pubKeyAddress("77".repeat(28)), 0);

const fixture: VaultPolicy = {
  oracle: {
    policy: oracleKey,
    name: "4d414e444154455f4f5241434c455f5631",
    script: oracleKey,
    updater: { kind: "key", hash: oracleKey },
    offer: { policy: "", name: "" },
    ask: { policy: "44".repeat(28), name: "74657374" },
    offerDecimals: 6n,
    askDecimals: 6n,
  },
  adapterScript: oracleKey,
  orderScript: orderScriptHash,
  maxOracleAgeMs: 60_000n,
  maxValidityMs: 10_000n,
  maxOrderLifetimeMs: 60_000n,
  maxSlippageBps: 100n,
  maxTradesPerDay: 4n,
  maxTradeLovelace: 10_000_000n,
  maxDailyLovelace: 20_000_000n,
  maxBatcherFeeLovelace: 1_000_000n,
  maxOrderDepositLovelace: 2_000_000n,
  minVaultLovelace: 3_000_000n,
  maxTradeBps: 2500n,
  cooldownMs: 60_000n,
};

function makeOfflineBuilder() {
  return new TxBuilder({
    network: "preprod",
    params: {
      ...DEFAULT_PROTOCOL_PARAMETERS,
      maxTxSize: 16384,
      coinsPerUtxoSize: 4310,
      collateralPercent: 150,
      maxCollateralInputs: 3,
    },
    costModels: [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ],
  });
}

function mockWallet(address: string, utxos: UTxO[]) {
  return {
    getChangeAddress: async () => address,
    getUtxos: async () => utxos,
    getCollateral: async () => [utxos[0]],
  };
}

describe("Vault ABI v4 encoding & blueprint", () => {
  it("encodes VaultDatum v4 with version == 4 and orderScript", () => {
    const datum = initialVaultData(ownerPkh, ownerAddress, fixture, 0n);
    const decoded = deserializeDatum<{ constructor: bigint; fields: { int?: bigint }[] }>(
      serializeData(datum),
    );
    expect(decoded.constructor).toBe(0n);
    expect(decoded.fields).toHaveLength(12);
    expect(decoded.fields[0].int).toBe(VAULT_ABI_VERSION);
    expect(VAULT_ABI_VERSION).toBe(4n);
    expect(resolveDataHash(policyData(fixture))).toHaveLength(64);
  });

  it("matches the Aiken order marker domain, input and nonce vector", () => {
    expect(markerName({ txHash: "55".repeat(32), outputIndex: 1 }, 0n)).toBe(
      "da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994",
    );
  });

  const adapterTemplate = bundledBlueprint?.validators.find(
    ({ title }) => title === "minswap_v2_adapter.minswap_v2_adapter.spend",
  );
  it.runIf(Boolean(adapterTemplate))(
    "derives parameterized vault, vault_settings, and minswap_v2_adapter scripts (with optional stake credential)",
    () => {
      const settingsDep = vaultSettingsDeployment({ txHash: "66".repeat(32), outputIndex: 0 }, ownerPkh, 0);
      const vault = vaultDeployment(
        { txHash: "55".repeat(32), outputIndex: 0 },
        { policyId: settingsDep.policyId, tokenName: settingsDep.name },
        0,
      );
      const adapterDep = minswapV2AdapterDeployment(vault.policyId, vault.name, 0);
      const adapter = new MinswapV2Adapter(vault.policyId, vault.name, orderScriptHash, 0, {
        orderStakeCredential: { kind: "key", hash: stakeKeyHash },
        adapterStakeCredential: { kind: "key", hash: stakeKeyHash },
      });
      expect(settingsDep.policyId).toHaveLength(56);
      expect(adapter.mode).toBe("ASYNCHRONOUS");
      expect(adapter.adapter.scriptHash).toBe(adapterDep.scriptHash);
      expect(adapter.adapter.scriptHash).toHaveLength(56);
      expect(adapter.orderAddress.startsWith("addr_test1")).toBe(true);
      expect(adapter.orderAddress).toBe(
        scriptAddress(orderScriptHash, 0, { kind: "key", hash: stakeKeyHash }),
      );
    },
  );

  it("serializes VaultSettings (5 fields), PendingOrder, AuthorizationMethod, and real Minswap V2 OrderV2 datum (9 fields)", () => {
    const settings: VaultSettings = {
      pauseProtocol: false,
      globalMaxBatcherFeeLovelace: 2_000_000n,
      authorizedOracles: [
        {
          policy: oracleKey,
          name: "4d414e444154455f4f5241434c455f5631",
          script: oracleKey,
          updater: { kind: "key", hash: oracleKey },
          format: "MandateFeedV1",
        },
      ],
      authorizedOrderScripts: [orderScriptHash],
      authorizedAdapterScripts: [oracleKey],
    };
    const settingsDecoded = deserializeDatum<{ constructor: bigint; fields: unknown[] }>(
      serializeData(vaultSettingsData(settings)),
    );
    expect(settingsDecoded.constructor).toBe(0n);
    expect(settingsDecoded.fields).toHaveLength(5);

    const order = {
      orderId: "ab".repeat(32),
      assetIn: { policy: "", name: "" },
      amountIn: 5_000_000n,
      expectedMinOut: 2_475_000n,
      deadline: 1_800_000_000_000n,
      nonce: 0n,
      oracleSequence: 1n,
      batcherFeeLovelace: 700_000n,
      orderDepositLovelace: 2_000_000n,
    };
    const orderDecoded = deserializeDatum<{ constructor: bigint; fields: unknown[] }>(
      serializeData(pendingOrderData(order)),
    );
    expect(orderDecoded.fields).toHaveLength(9);

    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(authorizationMethodData({ kind: "signature", pubKeyHash: ownerPkh })),
      ).constructor,
    ).toBe(0n);
    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(authorizationMethodData({ kind: "spendScript", scriptHash: oracleKey })),
      ).constructor,
    ).toBe(1n);
    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(authorizationMethodData({ kind: "withdrawScript", scriptHash: oracleKey })),
      ).constructor,
    ).toBe(2n);
    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(authorizationMethodData({ kind: "mintScript", scriptHash: oracleKey })),
      ).constructor,
    ).toBe(3n);

    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(extraDatumData({ kind: "none" })),
      ).constructor,
    ).toBe(0n);
    expect(
      deserializeDatum<{ constructor: bigint }>(
        serializeData(swapAmountData({ kind: "specificAmount", amount: 5_000_000n })),
      ).constructor,
    ).toBe(0n);
    expect(
      deserializeDatum<{ constructor: bigint; fields: unknown[] }>(
        serializeData(
          orderStepData({
            kind: "swapExactIn",
            aToBDirection: true,
            swapAmount: { kind: "specificAmount", amount: 5_000_000n },
            minimumReceive: 2_475_000n,
            killable: false,
          }),
        ),
      ).fields,
    ).toHaveLength(4);

    const stakedAdapterAddr = scriptAddress(oracleKey, 0, { kind: "key", hash: stakeKeyHash });
    const minswapDatum = minswapOrderDatumData({
      canceller: { kind: "signature", pubKeyHash: ownerPkh },
      refundReceiver: stakedAdapterAddr,
      refundReceiverDatum: { kind: "none" },
      successReceiver: stakedAdapterAddr,
      successReceiverDatum: { kind: "none" },
      lpAsset,
      step: {
        kind: "swapExactIn",
        aToBDirection: true,
        swapAmount: { kind: "specificAmount", amount: order.amountIn },
        minimumReceive: order.expectedMinOut,
        killable: false,
      },
      maxBatcherFee: order.batcherFeeLovelace,
      expirySetting: { expiredTime: order.deadline, maxTip: 100_000n },
    });
    const minswapDecoded = deserializeDatum<{ constructor: bigint; fields: unknown[] }>(
      serializeData(minswapDatum),
    );
    expect(minswapDecoded.constructor).toBe(0n);
    expect(minswapDecoded.fields).toHaveLength(9);
  });
});

describe("MANDATE_ORACLE_V1 & native Charli3 OracleFeed encoding", () => {
  it("encodes exact rational numerator/denominator and computes bigint ceilQuote", () => {
    const obs = {
      offer: { policy: "", name: "" },
      ask: { policy: "44".repeat(28), name: "74657374" },
      offerDecimals: 6n,
      askDecimals: 6n,
      numerator: 3n,
      denominator: 7n,
      observedAtMs: 1_700_000_000_000n,
      sequence: 42n,
    };
    const encoded = oracleFeedData(oracleKey, obs);
    const decoded = deserializeDatum<{
      constructor: bigint;
      fields: [{ bytes: string }, { constructor: bigint; fields: { int?: bigint }[] }];
    }>(serializeData(encoded));
    expect(decoded.fields[0].bytes).toBe(oracleKey);
    expect(decoded.fields[1].fields[5].int).toBe(3n);
    expect(decoded.fields[1].fields[6].int).toBe(7n);
    expect(decoded.fields[1].fields[7].int).toBe(1_700_000_000_000n);
    expect(decoded.fields[1].fields[8].int).toBe(42n);

    // ceil(10_000_000 * 3 * 10^6 * 9900 / (7 * 10^6 * 10000)) = ceil(297_000_000 / 70) = 4_242_858
    expect(ceilQuote(10_000_000n, obs, 100n)).toBe(4_242_858n);
  });

  it("serializes and parses native Charli3 direct and wrapped OracleFeed datums", () => {
    const config = {
      offer: { policy: "", name: "" },
      ask: { policy: "44".repeat(28), name: "74657374" },
      offerDecimals: 6n,
      askDecimals: 6n,
    };
    const c3 = { priceRaw: 500_000n, createdAtMs: 1_700_000_000_000n, expiryMs: 1_700_060_000_000n };
    const converted = charli3ToFeedObservation(c3, config);
    expect(converted.numerator).toBe(1n);
    expect(converted.denominator).toBe(2n);
    expect(converted.sequence).toBe(c3.createdAtMs);

    for (const wrapped of [false, true]) {
      const utxo: UTxO = {
        input: { txHash: "bb".repeat(32), outputIndex: 0 },
        output: {
          address: ownerAddress,
          amount: [{ unit: "lovelace", quantity: "2000000" }],
          plutusData: serializeData(charli3FeedData({ ...c3, wrapped })),
        },
      };
      const parsed = parseOracleUtxoObservation(utxo, config, "Charli3FeedV1");
      expect(parsed).toEqual(converted);
    }
  });

  it("rejects non-reduced or non-positive rationals", () => {
    const base = {
      offer: { policy: "", name: "" },
      ask: { policy: "44".repeat(28), name: "74657374" },
      offerDecimals: 6n,
      askDecimals: 6n,
      observedAtMs: 1_700_000_000_000n,
      sequence: 1n,
    };
    expect(() => validateFeedObservation({ ...base, numerator: 2n, denominator: 4n })).toThrow(
      /reduced/,
    );
    expect(() => validateFeedObservation({ ...base, numerator: 0n, denominator: 1n })).toThrow(
      /numerator/,
    );
    expect(() => validateFeedObservation({ ...base, numerator: 1n, denominator: 0n })).toThrow(
      /denominator/,
    );
  });
});

describe("ABI v4 SubmitRebalance, SettleRebalance, CancelRebalance builders & Plutus V3 evaluation", () => {
  const vaultSeed = { txHash: "11".repeat(32), outputIndex: 0 };
  const oracleSeed = { txHash: "22".repeat(32), outputIndex: 0 };

  function setupFixtures(options?: {
    withStaking?: boolean;
    oracleFormat?: "MandateFeedV1" | "Charli3FeedV1";
    charli3Wrapped?: boolean;
  }) {
    const builder = makeOfflineBuilder();
    const vault = vaultDeployment(vaultSeed, settingsRef, 0);
    const oracle = oracleDeployment(oracleSeed, oracleKey, 0);
    const stakeOpt = options?.withStaking
      ? {
          orderStakeCredential: { kind: "key" as const, hash: stakeKeyHash },
          adapterStakeCredential: { kind: "key" as const, hash: stakeKeyHash },
        }
      : undefined;
    const adapter = new MinswapV2Adapter(vault.policyId, vault.name, orderScriptHash, 0, stakeOpt);
    const lowerSlot = 100_000_000;
    const upperSlot = lowerSlot + 10;
    const lowerMs = BigInt(builder.timeAt(lowerSlot));
    const deadlineMs = lowerMs + 30_000n;
    const oracleFormat = options?.oracleFormat ?? "MandateFeedV1";

    const charli3Policy = "99".repeat(28);
    const charli3Script = "88".repeat(28);
    const charli3Name = "4f7261636c6546656564";
    const oraclePolicy = oracleFormat === "Charli3FeedV1" ? charli3Policy : oracle.policyId;
    const oracleName = oracleFormat === "Charli3FeedV1" ? charli3Name : oracle.name;
    const oracleScript = oracleFormat === "Charli3FeedV1" ? charli3Script : oracle.policyId;
    const oracleAddress =
      oracleFormat === "Charli3FeedV1"
        ? scriptAddress(
            charli3Script,
            0,
            options?.withStaking ? { kind: "key", hash: stakeKeyHash } : undefined,
          )
        : oracle.address;

    const policy: VaultPolicy = {
      ...fixture,
      oracle: {
        ...fixture.oracle,
        policy: oraclePolicy,
        name: oracleName,
        script: oracleScript,
        updater:
          oracleFormat === "Charli3FeedV1"
            ? { kind: "script", hash: charli3Script }
            : { kind: "key", hash: oracleKey },
      },
      adapterScript: adapter.adapter.scriptHash,
      orderScript: orderScriptHash,
    };

    const settings: VaultSettings = {
      pauseProtocol: false,
      globalMaxBatcherFeeLovelace: 1_500_000n,
      authorizedOracles: [
        {
          policy: oraclePolicy,
          name: oracleName,
          script: oracleScript,
          updater: policy.oracle.updater,
          format: oracleFormat,
        },
      ],
      authorizedOrderScripts: [orderScriptHash],
      authorizedAdapterScripts: [adapter.adapter.scriptHash],
    };

    const settingsUtxo: UTxO = {
      input: { txHash: "aa".repeat(32), outputIndex: 0 },
      output: {
        address: ownerAddress,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: settingsRef.policyId + settingsRef.tokenName, quantity: "1" },
        ],
        plutusData: serializeData(vaultSettingsDatumData(settings)),
      },
    };

    const oraclePlutusData =
      oracleFormat === "Charli3FeedV1"
        ? serializeData(
            charli3FeedData({
              priceRaw: 500_000n, // 0.5
              createdAtMs: lowerMs,
              expiryMs: lowerMs + 60_000n,
              wrapped: options?.charli3Wrapped,
            }),
          )
        : serializeData(
            oracleFeedData(oracleKey, {
              offer: policy.oracle.offer,
              ask: policy.oracle.ask,
              offerDecimals: 6n,
              askDecimals: 6n,
              numerator: 1n,
              denominator: 2n,
              observedAtMs: lowerMs,
              sequence: 5n,
            }),
          );

    const oracleUtxo: UTxO = {
      input: { txHash: "bb".repeat(32), outputIndex: 0 },
      output: {
        address: oracleAddress,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: oraclePolicy + oracleName, quantity: "1" },
        ],
        plutusData: oraclePlutusData,
      },
    };

    const vaultUtxo: UTxO = {
      input: { txHash: "cc".repeat(32), outputIndex: 0 },
      output: {
        address: vault.address,
        amount: [
          { unit: "lovelace", quantity: "20000000" },
          { unit: vault.unit, quantity: "1" },
        ],
        plutusData: serializeData(
          mConStr0([
            4n,
            mConStr0([ownerPkh]),
            mConStr0([mConStr0([ownerPkh]), { alternative: 1, fields: [] }]),
            policyData(policy),
            0n,
            mConStr0([mConStr0([agentPkh, deadlineMs + 60_000n])]),
            0n,
            lowerMs / 86_400_000n,
            0n,
            0n,
            mConStr0([]),
            { alternative: 1, fields: [] },
          ]),
        ),
      },
    };

    const feeUtxo: UTxO = {
      input: { txHash: "dd".repeat(32), outputIndex: 0 },
      output: {
        address: agentAddress,
        amount: [{ unit: "lovelace", quantity: "20000000" }],
      },
    };

    const vaultReference: UTxO = {
      input: { txHash: "dc".repeat(32), outputIndex: 0 },
      output: {
        address: ownerAddress,
        amount: [{ unit: "lovelace", quantity: "80000000" }],
        scriptRef: resolveScriptRef(vault.script),
      },
    };

    return {
      builder,
      vault,
      vaultReference,
      oracle,
      adapter,
      policy,
      settings,
      settingsUtxo,
      oracleUtxo,
      oracleFormat,
      vaultUtxo,
      feeUtxo,
      lowerSlot,
      upperSlot,
      lowerMs,
      deadlineMs,
    };
  }

  it("rejects batcher_fee_lovelace <= 0n, > max_batcher_fee_lovelace, or > global_max_batcher_fee_lovelace", async () => {
    const f = setupFixtures();
    const base = {
      builder: f.builder,
      payer: mockWallet(agentAddress, [f.feeUtxo]),
      deployment: f.vault,
      vaultUtxo: f.vaultUtxo,
      settingsUtxo: f.settingsUtxo,
      settings: f.settings,
      oracleUtxo: f.oracleUtxo,
      adapter: f.adapter,
      offer: f.policy.oracle.offer,
      ask: f.policy.oracle.ask,
      lpAsset,
      offered: 5_000_000n,
      minimum: 2_475_000n,
      deadlineMs: f.deadlineMs,
      intentExpiryMs: f.deadlineMs,
      orderDepositLovelace: 2_000_000n,
      canceller: { kind: "signature" as const, pubKeyHash: ownerPkh },
      lowerSlot: f.lowerSlot,
      upperSlot: f.upperSlot,
    };

    await expect(buildSubmitRebalanceTx({ ...base, batcherFeeLovelace: 0n })).rejects.toThrow(
      /strictly positive/,
    );
    await expect(
      buildSubmitRebalanceTx({ ...base, batcherFeeLovelace: f.policy.maxBatcherFeeLovelace + 1n }),
    ).rejects.toThrow(/max_batcher_fee_lovelace/);
    await expect(
      buildSubmitRebalanceTx({
        ...base,
        settings: { ...f.settings, globalMaxBatcherFeeLovelace: 500_000n },
        batcherFeeLovelace: 700_000n,
      }),
    ).rejects.toThrow(/global_max_batcher_fee_lovelace/);
  });

  it("rejects canceller attempting agent_pkh or WithdrawScript/MintScript", () => {
    expect(() =>
      validateOrderCanceller(
        { kind: "signature", pubKeyHash: agentPkh },
        ownerPkh,
        oracleKey,
        agentPkh,
      ),
    ).toThrow(/agent_pkh/);
    expect(() =>
      validateOrderCanceller(
        { kind: "withdrawScript", scriptHash: oracleKey },
        ownerPkh,
        oracleKey,
        agentPkh,
      ),
    ).toThrow(/Signature/);
    expect(() =>
      validateOrderCanceller(
        { kind: "mintScript", scriptHash: oracleKey },
        ownerPkh,
        oracleKey,
        agentPkh,
      ),
    ).toThrow(/Signature/);
  });

  it("evaluates real Minswap V2 OrderV2 SubmitRebalance (with staking + expirySetting), post-deadline SettleRebalance, and CancelRebalance in Plutus V3", async () => {
    const f = setupFixtures({ withStaking: true });

    // 1. SubmitRebalance with real Minswap V2 OrderV2 datum + staking credentials + expirySetting
    const submitTx = await buildSubmitRebalanceTx({
      builder: f.builder,
      payer: mockWallet(agentAddress, [f.feeUtxo]),
      deployment: f.vault,
      vaultUtxo: f.vaultUtxo,
      vaultReference: f.vaultReference,
      settingsUtxo: f.settingsUtxo,
      settings: f.settings,
      oracleUtxo: f.oracleUtxo,
      adapter: f.adapter,
      offer: f.policy.oracle.offer,
      ask: f.policy.oracle.ask,
      lpAsset,
      offered: 5_000_000n,
      minimum: 2_475_000n,
      deadlineMs: f.deadlineMs,
      intentExpiryMs: f.deadlineMs,
      batcherFeeLovelace: 700_000n,
      orderDepositLovelace: 2_000_000n,
      canceller: { kind: "spendScript", scriptHash: f.adapter.adapter.scriptHash },
      expirySetting: { expiredTime: f.deadlineMs, maxTip: 100_000n },
      lowerSlot: f.lowerSlot,
      upperSlot: f.upperSlot,
    });
    const vaultOut = submitTx.outputs.find((o) => o.label === "vault");
    const orderOut = submitTx.outputs.find((o) => o.label === "order");
    expect(vaultOut).toBeDefined();
    expect(orderOut).toBeDefined();
    expect(orderOut!.address).toBe(f.adapter.orderAddress);

    // Build PendingRebalance Vault UTxO from submitTx's vault output
    const pendingVaultUtxo: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: f.vault.address,
        amount: [
          { unit: "lovelace", quantity: "12300000" },
          { unit: f.vault.unit, quantity: "1" },
        ],
        plutusData: serializeData(
          mConStr0([
            4n,
            mConStr0([ownerPkh]),
            mConStr0([mConStr0([ownerPkh]), { alternative: 1, fields: [] }]),
            policyData(f.policy),
            0n,
            { alternative: 1, fields: [] }, // agent == None!
            1n,
            f.lowerMs / 86_400_000n,
            1n,
            5_000_000n,
            {
              alternative: 1,
              fields: [
                pendingOrderData({
                  orderId: markerName(f.vaultUtxo.input, 0n),
                  assetIn: f.policy.oracle.offer,
                  amountIn: 5_000_000n,
                  expectedMinOut: 2_475_000n,
                  deadline: f.deadlineMs,
                  nonce: 0n,
                  oracleSequence: 5n,
                  batcherFeeLovelace: 700_000n,
                  orderDepositLovelace: 2_000_000n,
                }),
              ],
            },
            mConStr0([f.lowerMs + 10_000n]),
          ]),
        ),
      },
    };

    const adapterSettledUtxo: UTxO = {
      input: { txHash: "ff".repeat(32), outputIndex: 0 },
      output: {
        address: f.adapter.adapter.address,
        amount: [
          { unit: "lovelace", quantity: "2500000" }, // 500k excess lovelace over 2 ADA order deposit
          { unit: f.policy.oracle.ask.policy + f.policy.oracle.ask.name, quantity: "2500000" },
        ],
      },
    };

    // 2. Post-deadline SettleRebalance with valid ask proceeds (must succeed even after deadline!)
    const afterDeadlineSlot = f.lowerSlot + 35;
    const settleTx = await buildSettleRebalanceTx({
      builder: f.builder,
      payer: mockWallet(keeperAddress, [
        { ...f.feeUtxo, output: { ...f.feeUtxo.output, address: keeperAddress } },
      ]),
      deployment: f.vault,
      vaultUtxo: pendingVaultUtxo,
      vaultReference: f.vaultReference,
      adapter: f.adapter,
      adapterUtxos: [adapterSettledUtxo],
      received: 2_500_000n,
      lowerSlot: afterDeadlineSlot,
      upperSlot: afterDeadlineSlot + 5,
    });
    expect(settleTx.outputs.some((o) => o.address === f.adapter.adapter.address)).toBe(false);
    const settledVaultOut = settleTx.outputs.find((o) => o.label === "vault");
    expect(settledVaultOut).toBeDefined();
    // All 2.5 ADA from adapter must be conserved into the vault (12.3 + 2.5 = 14.8 ADA)
    expect(settledVaultOut!.value.lovelace).toBe(14_800_000n);

    // 3. CancelRebalance by owner before deadline
    const adapterRefundUtxo: UTxO = {
      input: { txHash: "fe".repeat(32), outputIndex: 0 },
      output: {
        address: f.adapter.adapter.address,
        amount: [{ unit: "lovelace", quantity: "7000000" }],
      },
    };
    const ownerCancelTx = await buildCancelRebalanceTx({
      builder: f.builder,
      payer: mockWallet(ownerAddress, [
        { ...f.feeUtxo, output: { ...f.feeUtxo.output, address: ownerAddress } },
      ]),
      deployment: f.vault,
      vaultUtxo: pendingVaultUtxo,
      vaultReference: f.vaultReference,
      adapter: f.adapter,
      adapterUtxos: [adapterRefundUtxo],
      lowerSlot: f.lowerSlot,
      upperSlot: f.upperSlot,
    });
    expect(ownerCancelTx.outputs.find((o) => o.label === "vault")).toBeDefined();

    // 4. CancelRebalance by keeper after deadline (even when agent == None)
    const keeperCancelTx = await buildCancelRebalanceTx({
      builder: f.builder,
      payer: mockWallet(keeperAddress, [
        { ...f.feeUtxo, output: { ...f.feeUtxo.output, address: keeperAddress } },
      ]),
      deployment: f.vault,
      vaultUtxo: pendingVaultUtxo,
      vaultReference: f.vaultReference,
      adapter: f.adapter,
      adapterUtxos: [adapterRefundUtxo],
      lowerSlot: afterDeadlineSlot,
      upperSlot: afterDeadlineSlot + 5,
    });
    expect(keeperCancelTx.outputs.find((o) => o.label === "vault")).toBeDefined();
  });

  it("rejects keeper excess-lovelace sweep from adapter in Plutus V3 evaluation", async () => {
    const f = setupFixtures();
    const pendingVaultUtxo: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: f.vault.address,
        amount: [
          { unit: "lovelace", quantity: "12300000" },
          { unit: f.vault.unit, quantity: "1" },
        ],
        plutusData: serializeData(
          mConStr0([
            4n,
            mConStr0([ownerPkh]),
            mConStr0([mConStr0([ownerPkh]), { alternative: 1, fields: [] }]),
            policyData(f.policy),
            0n,
            { alternative: 1, fields: [] },
            1n,
            f.lowerMs / 86_400_000n,
            1n,
            5_000_000n,
            {
              alternative: 1,
              fields: [
                pendingOrderData({
                  orderId: markerName(f.vaultUtxo.input, 0n),
                  assetIn: f.policy.oracle.offer,
                  amountIn: 5_000_000n,
                  expectedMinOut: 2_475_000n,
                  deadline: f.deadlineMs,
                  nonce: 0n,
                  oracleSequence: 5n,
                  batcherFeeLovelace: 700_000n,
                  orderDepositLovelace: 2_000_000n,
                }),
              ],
            },
            mConStr0([f.lowerMs + 10_000n]),
          ]),
        ),
      },
    };

    // Adapter holds 5 ADA lovelace (3 ADA excess above 2 ADA orderDepositLovelace) + ask tokens
    const adapterExcessUtxo: UTxO = {
      input: { txHash: "ff".repeat(32), outputIndex: 0 },
      output: {
        address: f.adapter.adapter.address,
        amount: [
          { unit: "lovelace", quantity: "5000000" },
          { unit: f.policy.oracle.ask.policy + f.policy.oracle.ask.name, quantity: "2500000" },
        ],
      },
    };

    // Attempt to sweep the 3 ADA excess lovelace to the keeper by only returning 2 ADA to the vault
    const askUnit = f.policy.oracle.ask.policy + f.policy.oracle.ask.name;
    const nextVaultDatum = mConStr0([
      4n,
      mConStr0([ownerPkh]),
      mConStr0([mConStr0([ownerPkh]), { alternative: 1, fields: [] }]),
      policyData(f.policy),
      0n,
      { alternative: 1, fields: [] },
      2n,
      f.lowerMs / 86_400_000n,
      1n,
      5_000_000n,
      mConStr0([]),
      mConStr0([f.lowerMs + 10_000n]),
    ]);

    await expect(
      f.builder.build(
        [
          validity({ invalidBefore: f.lowerSlot, invalidHereafter: f.upperSlot }),
          spend.plutus({
            utxo: pendingVaultUtxo,
            script: vaultScriptSource(f.vault, f.vaultReference),
            redeemer: { data: mConStr(2, []) },
          }),
          spend.plutus({
            utxo: adapterExcessUtxo,
            script: f.adapter.adapter.script,
            redeemer: { data: f.adapter.settleRedeemer() },
          }),
          output({
            address: f.vault.address,
            value: {
              lovelace: 14_300_000n, // only 12.3 + 2.0 ADA; missing 3.0 ADA excess!
              [f.vault.unit]: 1n,
              [askUnit]: 2_500_000n,
            },
            datum: { type: "inline", data: nextVaultDatum },
            label: "vault",
          }),
        ],
        {
          payer: mockWallet(keeperAddress, [
            { ...f.feeUtxo, output: { ...f.feeUtxo.output, address: keeperAddress } },
          ]),
        },
      ),
    ).rejects.toThrow(/script evaluation failed/i);
  });

  it("evaluates native Charli3 OracleFeed (direct and wrapped) in SubmitRebalance Plutus V3", async () => {
    for (const charli3Wrapped of [false, true]) {
      const f = setupFixtures({
        withStaking: true,
        oracleFormat: "Charli3FeedV1",
        charli3Wrapped,
      });
      const submitTx = await buildSubmitRebalanceTx({
        builder: f.builder,
        payer: mockWallet(agentAddress, [f.feeUtxo]),
        deployment: f.vault,
        vaultUtxo: f.vaultUtxo,
        vaultReference: f.vaultReference,
        settingsUtxo: f.settingsUtxo,
        settings: f.settings,
        oracleUtxo: f.oracleUtxo,
        oracleFormat: "Charli3FeedV1",
        adapter: f.adapter,
        offer: f.policy.oracle.offer,
        ask: f.policy.oracle.ask,
        lpAsset,
        offered: 5_000_000n,
        minimum: 2_475_000n,
        deadlineMs: f.deadlineMs,
        intentExpiryMs: f.deadlineMs,
        batcherFeeLovelace: 700_000n,
        orderDepositLovelace: 2_000_000n,
        canceller: { kind: "signature", pubKeyHash: ownerPkh },
        lowerSlot: f.lowerSlot,
        upperSlot: f.upperSlot,
      });
      expect(submitTx.outputs.find((o) => o.label === "order")).toBeDefined();
      expect(submitTx.outputs.find((o) => o.label === "vault")).toBeDefined();
    }
  });
});
