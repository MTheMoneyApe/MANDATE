import {
  DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress, serializeAddressObj, serializeData, TxBuilder, type UTxO,
} from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";
import { mintInitial, buildReferencePublication } from "../scripts/remote-preprod-build.js";
import {
  BlockfrostReader, OgmiosEvaluator, blockfrostBudget, ogmiosBudget, paymentKey, protocol, pureAda, reference, reserved,
} from "../scripts/remote-preprod-provider.js";
import { initialVaultData, vaultDeployment, type VaultPolicy } from "./vault/builders.js";
import { escrowDeployment } from "./vault/lifecycle.js";
import { oracleDeployment, oracleFeedData } from "./vault/oracle.js";

// Synthetic funding and parameters for offline evaluation only. Never used by the live entry point.
const owner = "ab".repeat(28);
const publisher = "bc".repeat(28);
const ownerAddress = serializeAddressObj(pubKeyAddress(owner), 0);
const publisherAddress = serializeAddressObj(pubKeyAddress(publisher), 0);
const payout = serializeAddressObj(pubKeyAddress("cd".repeat(28)), 0);
const ref = (index: number) => reference(`${index.toString(16).padStart(64, "0")}#0`);
const funded = (index: number, address: string, quantity = "200000000"): UTxO =>
  ({ input: ref(index), output: { address, amount: [{ unit: "lovelace", quantity }] } });

describe("remote Preprod preflight offline regression", () => {
  it("rejects duplicated reservations, Mainnet addresses and invalid indices", () => {
    const entries = ["a", "b", "c", "d", "e", "f", "g"].map((name, i) => [name, ref(i)]);
    expect(() => reserved(Object.fromEntries(entries))).not.toThrow();
    expect(() => reserved(Object.fromEntries([...entries.slice(0, 6), ["g", ref(0)]]))).toThrow("distinct");
    expect(() => paymentKey(serializeAddressObj(pubKeyAddress(owner), 1))).toThrow("testnet");
    expect(() => reference(`${"ab".repeat(32)}#65536`)).toThrow("out-ref");
  });

  it("rejects a foreign address, token-bearing collateral, datum and script reference", () => {
    const input = ref(1);
    const row = {
      address: ownerAddress, tx_hash: input.txHash, output_index: 0,
      data_hash: null, inline_datum: null, reference_script_hash: null,
      amount: [{ unit: "lovelace", quantity: "10000000" }],
    };
    expect(pureAda(row, input, ownerAddress).input).toEqual(input);
    for (const change of [
      { address: publisherAddress }, { output_index: 1 }, { inline_datum: "00" },
      { reference_script_hash: owner }, { amount: [...row.amount, { unit: owner, quantity: "1" }] },
    ]) expect(() => pureAda({ ...row, ...change }, input, ownerAddress)).toThrow("only ADA");
  });

  it("rejects an incorrect epoch, malformed budgets and wrong redeemer purpose", () => {
    expect(() => protocol({ epoch: 1 }, 2)).toThrow("epoch");
    const liveShapeFixture = {
      epoch: 2, protocol_major_ver: 10, coins_per_utxo_size: "4310", max_tx_size: 16384, max_val_size: 5000,
      min_fee_a: 44, min_fee_b: 155381, collateral_percent: 150, max_collateral_inputs: 3,
      max_tx_ex_mem: "16500000", max_tx_ex_steps: "10000000000",
      price_mem: 0.0577, price_step: 0.0000721, min_fee_ref_script_cost_per_byte: 15,
      cost_models_raw: { PlutusV1: [1], PlutusV2: [2], PlutusV3: [3] },
    };
    expect(protocol(liveShapeFixture, 2).params.coinsPerUtxoSize).toBe(4310);
    expect(() => protocol({ ...liveShapeFixture, price_mem: null }, 2)).toThrow("price_mem");
    expect(() => protocol({ ...liveShapeFixture, cost_models_raw: {} }, 2)).toThrow("cost model");

    expect(() => blockfrostBudget({ result: { EvaluationResult: { "mint:0": { memory: -1, steps: 2 } } } }))
      .toThrow("memory");
    expect(() => blockfrostBudget({ result: { EvaluationResult: { "spend:0": { memory: 1, steps: 2 } } } })).toThrow();
    expect(() => ogmiosBudget([{ validator: { purpose: "spend", index: 0 }, budget: { cpu: 2, memory: 1 } }]))
      .toThrow("Unexpected");
    expect(ogmiosBudget([{ validator: { purpose: "mint", index: 0 }, budget: { cpu: 2, memory: 1 } }]))
      .toEqual({ tag: "MINT", index: 0, budget: { mem: 1, steps: 2 } });
  });

  it("uses only evaluation RPCs and rejects an Ogmios tip outside the Blockfrost chain", async () => {
    const hash = "ab".repeat(32);
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal("fetch", fetch);
    try {
      fetch.mockResolvedValueOnce(Response.json({ result: [
        { validator: { purpose: "mint", index: 0 }, budget: { memory: 1, cpu: 2 } },
      ] }));
      const reader = new BlockfrostReader("preprodFixture");
      expect(await reader.evaluateTx("84")).toEqual([{ tag: "MINT", index: 0, budget: { mem: 1, steps: 2 } }]);
      const [url, init] = fetch.mock.calls[0];
      expect(url).toBe("https://cardano-preprod.blockfrost.io/api/v0/utils/txs/evaluate/utxos?version=6");
      expect(init.redirect).toBe("error");

      const ogmios = new OgmiosEvaluator("https://ogmios.invalid");
      fetch.mockResolvedValueOnce(Response.json({ id: "mandate-preflight", result: { id: hash, slot: 1 } }));
      fetch.mockResolvedValueOnce(Response.json({ hash, slot: 2, time: Math.floor(Date.now() / 1000) }));
      await expect(ogmios.verifyTip(reader)).rejects.toThrow("Preprod");
      fetch.mockResolvedValueOnce(Response.json({ id: "mandate-preflight", result: [
        { validator: { purpose: "mint", index: 0 }, budget: { memory: 1, cpu: 2 } },
      ] }));
      await expect(ogmios.evaluateTx("84")).resolves.toEqual([{ tag: "MINT", index: 0, budget: { mem: 1, steps: 2 } }]);
      expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1].body)).method).toBe("evaluateTransaction");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("builds all five unsigned bodies and evaluates both real Plutus policies offline", async () => {
    const vaultSeed = funded(1, ownerAddress);
    const oracleSeed = funded(2, publisherAddress);
    const vaultCollateral = funded(6, ownerAddress, "10000000");
    const oracleCollateral = funded(7, publisherAddress, "10000000");
    const vault = vaultDeployment(vaultSeed.input, 0);
    const oracle = oracleDeployment(oracleSeed.input, publisher, 0);
    const escrow = escrowDeployment(0);
    const builder = new TxBuilder({
      network: "preprod",
      params: { ...DEFAULT_PROTOCOL_PARAMETERS, maxTxSize: 16384, coinsPerUtxoSize: 4310,
        collateralPercent: 150, maxCollateralInputs: 3 },
      costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    });
    const from = 100000000;
    const time = BigInt(builder.timeAt(from));
    const observation = {
      offer: { policy: "", name: "" }, ask: { policy: "ef".repeat(28), name: "aa" },
      offerDecimals: 6n, askDecimals: 6n, numerator: 1n, denominator: 2n,
      sequence: 0n, observedAtMs: time,
    };
    const policy: VaultPolicy = {
      oracle: { ...observation, policy: oracle.policyId, name: oracle.name,
        script: oracle.policyId, updater: { kind: "key", hash: publisher } },
      adapterScript: escrow.policyId, orderMarkerPolicy: escrow.policyId, maxOracleAgeMs: 120000n,
      maxValidityMs: 60000n, maxOrderLifetimeMs: 300000n, maxSlippageBps: 100n, maxTradesPerDay: 4n,
      maxTradeLovelace: 1000000n, maxDailyLovelace: 4000000n, maxBatcherFeeLovelace: 0n,
      maxOrderDepositLovelace: 5000000n, minVaultLovelace: 2000000n, maxTradeBps: 1000n, cooldownMs: 1000n,
    };
    const publications = await Promise.all([vault, oracle, escrow].map((dep, i) =>
      buildReferencePublication(builder, funded(i + 3, ownerAddress), payout, dep.script, from, from + 300),
    ));
    const oracleDatum = serializeData(oracleFeedData(publisher, observation));
    const vaultDatum = serializeData(initialVaultData(owner, payout, policy, time / 86400000n));
    const evaluator = builder.evaluator!;
    const deposits = await Promise.all([
      mintInitial(builder, { evaluateTx: (cbor) => evaluator.evaluateTx(cbor, [oracleSeed, oracleCollateral]) },
        oracleSeed, oracleCollateral, oracle, 5000000n, oracleDatum, from, from + 60),
      mintInitial(builder, { evaluateTx: (cbor) => evaluator.evaluateTx(cbor, [vaultSeed, vaultCollateral]) },
        vaultSeed, vaultCollateral, vault, 5000000n, vaultDatum, from, from + 60),
    ]);
    expect(new Set([...publications, ...deposits].map((item) => item.txId)).size).toBe(5);
    expect(publications.every((item) => item.memory === "0")).toBe(true);
    expect(deposits.every((item) => BigInt(item.memory) > 0n)).toBe(true);
    await expect(mintInitial(builder,
      { evaluateTx: (cbor) => evaluator.evaluateTx(cbor, [oracleSeed, oracleCollateral]) },
      oracleSeed, oracleCollateral, oracle, 5000000n, oracleDatum, from + 1, from + 61))
      .rejects.toThrow();
    await expect(mintInitial(builder, { evaluateTx: async () => [{
      tag: "MINT", index: 0, budget: { mem: 999_999_999, steps: 999_999_999_999 },
    }] }, vaultSeed, vaultCollateral, vault, 5000000n, vaultDatum, from, from + 60))
      .rejects.toThrow("budget");
    await expect(mintInitial(builder, evaluator, funded(1, ownerAddress, "1000000"), vaultCollateral,
      vault, 5000000n, vaultDatum, from, from + 60)).rejects.toThrow("does not cover capital");
  }, 30000);
});
