import {
  mConStr0,
  mConStr1,
  pubKeyAddress,
  serializeAddressObj,
  serializeData,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";

import {
  initialVaultData,
  payoutData,
  policyData,
  VAULT_ABI_VERSION,
  vaultDeployment,
  type VaultPolicy,
} from "../vault/builders.js";
import {
  credentialData,
  minswapV2AdapterDeployment,
  orderId,
  type PendingOrder,
  pendingOrderData,
  type VaultSettings,
  vaultSettingsDeployment,
} from "../vault/minswap-adapter.js";
import { charli3FeedData, ceilQuote } from "../vault/oracle.js";
import {
  assertPreprodBlockfrostUrl,
  assertPreprodGenesis,
  assertPreprodNetwork,
  assertSubmitAllowed,
  BlockfrostPreprodClient,
  discoverOracleObservation,
  evaluateKeeperDecision,
  inspectVaultUtxo,
  type RebalanceProposal,
  runKeeperCycle,
} from "./keeper.js";

const OWNER_PKH = "ab".repeat(28);
const UPDATER_PKH = "bc".repeat(28);
const ORDER_SCRIPT = "cc".repeat(28);
const ASK_POLICY = "ef".repeat(28);
const ASK_NAME = "74555344"; // "tUSD"
const ORACLE_POLICY = "dd".repeat(28);
const ORACLE_NAME = "4333"; // "C3"
const PAYOUT_ADDRESS = serializeAddressObj(pubKeyAddress("cd".repeat(28)), 0);
const ORACLE_ADDRESS = serializeAddressObj(pubKeyAddress(UPDATER_PKH), 0);

const VAULT_SEED = { txHash: "11".repeat(32), outputIndex: 0 };
const SETTINGS_SEED = { txHash: "22".repeat(32), outputIndex: 0 };

function createFixture() {
  const settingsDep = vaultSettingsDeployment(SETTINGS_SEED, OWNER_PKH, 0);
  const settingsRef = { policyId: settingsDep.policyId, tokenName: settingsDep.name };
  const deployment = vaultDeployment(VAULT_SEED, settingsRef, 0);
  const adapter = minswapV2AdapterDeployment(deployment.policyId, deployment.name, 0);

  const policy: VaultPolicy = {
    oracle: {
      policy: ORACLE_POLICY,
      name: ORACLE_NAME,
      script: ORACLE_POLICY,
      updater: { kind: "key", hash: UPDATER_PKH },
      offer: { policy: "", name: "" },
      ask: { policy: ASK_POLICY, name: ASK_NAME },
      offerDecimals: 6n,
      askDecimals: 6n,
    },
    adapterScript: adapter.policyId,
    orderScript: ORDER_SCRIPT,
    maxOracleAgeMs: 120_000n,
    maxValidityMs: 60_000n,
    maxOrderLifetimeMs: 300_000n,
    maxSlippageBps: 100n, // 1%
    maxTradesPerDay: 4n,
    maxTradeLovelace: 50_000_000n,
    maxDailyLovelace: 150_000_000n,
    maxBatcherFeeLovelace: 2_000_000n,
    maxOrderDepositLovelace: 2_000_000n,
    minVaultLovelace: 5_000_000n,
    maxTradeBps: 5_000n, // 50%
    cooldownMs: 10_000n,
  };

  const settings: VaultSettings = {
    pauseProtocol: false,
    globalMaxBatcherFeeLovelace: 2_000_000n,
    authorizedOracles: [
      {
        policy: ORACLE_POLICY,
        name: ORACLE_NAME,
        script: ORACLE_POLICY,
        updater: { kind: "key", hash: UPDATER_PKH },
        format: "Charli3FeedV1",
      },
    ],
    authorizedOrderScripts: [ORDER_SCRIPT],
    authorizedAdapterScripts: [adapter.policyId],
  };

  return { deployment, adapter, policy, settings };
}

function makeIdleVaultUtxo(
  deployment: ReturnType<typeof vaultDeployment>,
  policy: VaultPolicy,
  nowMs: bigint,
  lovelace = 100_000_000n,
): UTxO {
  const datum = serializeData(
    initialVaultData(OWNER_PKH, PAYOUT_ADDRESS, policy, nowMs / 86_400_000n),
  );
  return {
    input: { txHash: "aa".repeat(32), outputIndex: 0 },
    output: {
      address: deployment.address,
      amount: [
        { unit: "lovelace", quantity: lovelace.toString() },
        { unit: deployment.unit, quantity: "1" },
      ],
      plutusData: datum,
    },
  };
}

function makePendingVaultUtxo(
  deployment: ReturnType<typeof vaultDeployment>,
  policy: VaultPolicy,
  order: PendingOrder,
  nowMs: bigint,
  lovelace = 80_000_000n,
): UTxO {
  const datum = serializeData(
    mConStr0([
      VAULT_ABI_VERSION,
      credentialData({ kind: "key", hash: OWNER_PKH }),
      payoutData(PAYOUT_ADDRESS),
      policyData(policy),
      0n,
      mConStr1([]),
      order.nonce + 1n,
      nowMs / 86_400_000n,
      1n,
      order.amountIn,
      mConStr1([pendingOrderData(order)]),
      mConStr0([nowMs - 60_000n]),
    ]),
  );
  return {
    input: { txHash: "bb".repeat(32), outputIndex: 0 },
    output: {
      address: deployment.address,
      amount: [
        { unit: "lovelace", quantity: lovelace.toString() },
        { unit: deployment.unit, quantity: "1" },
      ],
      plutusData: datum,
    },
  };
}

function makeCharli3OracleUtxo(
  priceRaw: bigint,
  createdAtMs: bigint,
  expiryMs: bigint,
  wrapped = true,
): UTxO {
  return {
    input: { txHash: "cc".repeat(32), outputIndex: 1 },
    output: {
      address: ORACLE_ADDRESS,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: ORACLE_POLICY + ORACLE_NAME, quantity: "1" },
      ],
      plutusData: serializeData(charli3FeedData({ priceRaw, createdAtMs, expiryMs, wrapped })),
    },
  };
}

describe("Preprod Keeper network & Mainnet guards", () => {
  it("hard-rejects Mainnet and non-Preprod networks, URLs, and genesis magic", async () => {
    expect(() => assertPreprodNetwork("preprod")).not.toThrow();
    expect(() => assertPreprodNetwork("mainnet")).toThrow(/non-Preprod|Mainnet/i);
    expect(() => assertPreprodNetwork("preview")).toThrow(/non-Preprod|Mainnet/i);

    expect(assertPreprodBlockfrostUrl("https://cardano-preprod.blockfrost.io/api/v0")).toBe(
      "https://cardano-preprod.blockfrost.io/api/v0",
    );
    expect(() =>
      assertPreprodBlockfrostUrl("https://cardano-mainnet.blockfrost.io/api/v0"),
    ).toThrow(/Mainnet|non-Preprod/i);
    expect(() =>
      assertPreprodBlockfrostUrl("https://cardano-preview.blockfrost.io/api/v0"),
    ).toThrow(/non-Preprod/i);
    expect(() =>
      assertPreprodBlockfrostUrl("http://cardano-preprod.blockfrost.io/api/v0"),
    ).toThrow(/HTTPS/i);

    expect(() => assertPreprodGenesis({ network_magic: 1 })).not.toThrow();
    expect(() => assertPreprodGenesis({ network_magic: 764824073 })).toThrow(/network_magic/i);
    expect(() => assertPreprodGenesis({ network_magic: 2 })).toThrow(/network_magic/i);

    expect(
      () =>
        new BlockfrostPreprodClient("preprodKey123", {
          baseUrl: "https://cardano-mainnet.blockfrost.io/api/v0",
        }),
    ).toThrow(/Mainnet|non-Preprod/i);

    const mockFetch = vi.fn(async () => Response.json({ network_magic: 764824073 }));
    const client = new BlockfrostPreprodClient("preprodKey123", { fetchImpl: mockFetch as typeof fetch });
    await expect(client.verifyPreprodGenesis()).rejects.toThrow(/network_magic/i);
  });

  it("gates --submit behind explicit MANDATE_KEEPER_SUBMIT=1 and rejects Mainnet unconditionally", () => {
    expect(() =>
      assertSubmitAllowed({
        submit: false,
        network: "preprod",
        hasSigningKey: false,
      }),
    ).not.toThrow();

    expect(() =>
      assertSubmitAllowed({
        submit: true,
        submitEnv: "1",
        network: "mainnet",
        apiKey: "key",
        hasSigningKey: true,
      }),
    ).toThrow(/Mainnet|non-Preprod/i);

    expect(() =>
      assertSubmitAllowed({
        submit: true,
        submitEnv: undefined,
        network: "preprod",
        apiKey: "key",
        hasSigningKey: true,
      }),
    ).toThrow(/MANDATE_KEEPER_SUBMIT=1/);

    expect(() =>
      assertSubmitAllowed({
        submit: true,
        submitEnv: "1",
        network: "preprod",
        apiKey: "key",
        hasSigningKey: false,
      }),
    ).toThrow(/signing key/i);

    expect(() =>
      assertSubmitAllowed({
        submit: true,
        submitEnv: "1",
        network: "preprod",
        apiKey: "key",
        hasSigningKey: true,
      }),
    ).not.toThrow();
  });
});

describe("Preprod Keeper decision engine & dry-run cycle", () => {
  it("decides SubmitRebalance when vault is Idle with fresh native Charli3 oracle and valid proposal", () => {
    const { deployment, policy, settings } = createFixture();
    const nowMs = 1_750_000_000_000n;
    const vaultUtxo = makeIdleVaultUtxo(deployment, policy, nowMs);
    const vault = inspectVaultUtxo(deployment, vaultUtxo);

    // Charli3 wrapped Preprod feed: 0.50 tUSD per ADA (500_000 / 1_000_000)
    const oracleUtxo = makeCharli3OracleUtxo(500_000n, nowMs - 30_000n, nowMs + 300_000n, true);
    const found = discoverOracleObservation([oracleUtxo], policy, "Charli3FeedV1");
    expect(found).not.toBeNull();

    const amountIn = 10_000_000n; // 10 ADA
    const minOut = ceilQuote(amountIn, found!.observation, policy.maxSlippageBps);
    const proposal: RebalanceProposal = {
      action: "REBALANCE",
      amountIn,
      expectedMinOut: minOut,
      batcherFeeLovelace: 1_500_000n,
      orderDepositLovelace: 2_000_000n,
    };

    const decision = evaluateKeeperDecision({
      vault,
      adapterUtxos: [],
      oracleObservation: found!.observation,
      proposal,
      settings,
      nowMs,
    });

    expect(decision.action).toBe("SubmitRebalance");
    if (decision.action === "SubmitRebalance") {
      expect(decision.minAllowedOut).toBe(minOut);
      expect(decision.proposal.amountIn).toBe(amountIn);
    }
  });

  it("decides post-deadline SettleRebalance when valid ask proceeds >= expectedMinOut are at adapter", () => {
    const { deployment, adapter, policy, settings } = createFixture();
    const nowMs = 1_750_000_500_000n;
    const deadline = nowMs - 10_000n; // strictly past deadline
    const order: PendingOrder = {
      orderId: orderId({ txHash: "aa".repeat(32), outputIndex: 0 }, 0n),
      assetIn: { policy: "", name: "" },
      amountIn: 10_000_000n,
      expectedMinOut: 4_950_000n,
      deadline,
      nonce: 0n,
      oracleSequence: nowMs - 100_000n,
      batcherFeeLovelace: 1_500_000n,
      orderDepositLovelace: 2_000_000n,
    };

    const vaultUtxo = makePendingVaultUtxo(deployment, policy, order, nowMs);
    const vault = inspectVaultUtxo(deployment, vaultUtxo);

    const adapterProceeds: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: adapter.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: ASK_POLICY + ASK_NAME, quantity: "5000000" },
        ],
      },
    };

    const decision = evaluateKeeperDecision({
      vault,
      adapterUtxos: [adapterProceeds],
      oracleObservation: null,
      settings,
      nowMs,
    });

    expect(decision.action).toBe("SettleRebalance");
    if (decision.action === "SettleRebalance") {
      expect(decision.postDeadline).toBe(true);
      expect(decision.received).toBe(5_000_000n);
      expect(decision.adapterUtxos).toHaveLength(1);
    }
  });

  it("decides post-deadline CancelRebalance when no valid ask proceeds are at adapter", () => {
    const { deployment, policy, settings } = createFixture();
    const nowMs = 1_750_000_500_000n;
    const deadline = nowMs - 1_000n;
    const order: PendingOrder = {
      orderId: orderId({ txHash: "aa".repeat(32), outputIndex: 0 }, 0n),
      assetIn: { policy: "", name: "" },
      amountIn: 10_000_000n,
      expectedMinOut: 4_950_000n,
      deadline,
      nonce: 0n,
      oracleSequence: nowMs - 100_000n,
      batcherFeeLovelace: 1_500_000n,
      orderDepositLovelace: 2_000_000n,
    };

    const vaultUtxo = makePendingVaultUtxo(deployment, policy, order, nowMs);
    const vault = inspectVaultUtxo(deployment, vaultUtxo);

    const decision = evaluateKeeperDecision({
      vault,
      adapterUtxos: [],
      oracleObservation: null,
      settings,
      nowMs,
    });

    expect(decision.action).toBe("CancelRebalance");
    if (decision.action === "CancelRebalance") {
      expect(decision.postDeadline).toBe(true);
    }
  });

  it("decides HOLD on stale Charli3 oracle observation", () => {
    const { deployment, policy, settings } = createFixture();
    const nowMs = 1_750_000_500_000n;
    const vaultUtxo = makeIdleVaultUtxo(deployment, policy, nowMs);
    const vault = inspectVaultUtxo(deployment, vaultUtxo);

    // Observed 5 minutes ago (> maxOracleAgeMs of 120s)
    const staleOracleUtxo = makeCharli3OracleUtxo(
      500_000n,
      nowMs - 300_000n,
      nowMs - 60_000n,
      false,
    );
    const found = discoverOracleObservation([staleOracleUtxo], policy, "Charli3FeedV1");
    expect(found).not.toBeNull();

    const decision = evaluateKeeperDecision({
      vault,
      adapterUtxos: [],
      oracleObservation: found!.observation,
      proposal: {
        action: "REBALANCE",
        amountIn: 10_000_000n,
        expectedMinOut: 5_000_000n,
        batcherFeeLovelace: 1_500_000n,
        orderDepositLovelace: 2_000_000n,
      },
      settings,
      nowMs,
    });

    expect(decision.action).toBe("HOLD");
    expect(decision.reason).toMatch(/stale/i);
  });

  it("runs a full --dry-run cycle against mocked Blockfrost Preprod without ever calling /tx/submit", async () => {
    const { deployment, adapter, policy, settings } = createFixture();
    const nowSec = 1_750_000_000;
    const nowMs = BigInt(nowSec) * 1000n;
    const vaultUtxo = makeIdleVaultUtxo(deployment, policy, nowMs);
    const oracleUtxo = makeCharli3OracleUtxo(500_000n, nowMs - 15_000n, nowMs + 300_000n, true);

    const mockFetch = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith("/genesis")) {
        return Response.json({ network_magic: 1 });
      }
      if (target.endsWith("/blocks/latest")) {
        return Response.json({ hash: "ab".repeat(32), slot: 90_000_000, time: nowSec, epoch: 200 });
      }
      if (target.includes(encodeURIComponent(deployment.address))) {
        return Response.json([
          {
            address: deployment.address,
            tx_hash: vaultUtxo.input.txHash,
            output_index: vaultUtxo.input.outputIndex,
            amount: vaultUtxo.output.amount,
            inline_datum: vaultUtxo.output.plutusData,
          },
        ]);
      }
      if (target.includes(encodeURIComponent(adapter.address))) {
        return Response.json([]);
      }
      if (target.includes(encodeURIComponent(ORACLE_ADDRESS))) {
        return Response.json([
          {
            address: ORACLE_ADDRESS,
            tx_hash: oracleUtxo.input.txHash,
            output_index: oracleUtxo.input.outputIndex,
            amount: oracleUtxo.output.amount,
            inline_datum: oracleUtxo.output.plutusData,
          },
        ]);
      }
      throw new Error(`Unexpected fetch URL: ${target}`);
    });

    const client = new BlockfrostPreprodClient("preprodKey123", {
      fetchImpl: mockFetch as typeof fetch,
    });

    const report = await runKeeperCycle({
      client,
      deployment,
      oracleAddress: ORACLE_ADDRESS,
      oracleFormat: "Charli3FeedV1",
      settings,
      dryRun: true,
      network: "preprod",
      localProposal: (_vault, obs) => ({
        action: "REBALANCE",
        amountIn: 10_000_000n,
        expectedMinOut: ceilQuote(10_000_000n, obs, policy.maxSlippageBps),
        batcherFeeLovelace: 1_500_000n,
        orderDepositLovelace: 2_000_000n,
      }),
    });

    expect(report.network).toBe("preprod");
    expect(report.networkMagic).toBe(1);
    expect(report.dryRun).toBe(true);
    expect(report.decision.action).toBe("SubmitRebalance");
    expect(mockFetch.mock.calls.some(([u]) => String(u).includes("/tx/submit"))).toBe(false);
  });
});
