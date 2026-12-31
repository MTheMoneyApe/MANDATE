import { deserializeTx } from "@meshsdk/core-cst";
import { verifyEnvelope } from "../scripts/witness-fee.js";
import { auditArtifacts, historicalIds, readArtifacts } from "../scripts/historical-evidence.js";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress, serializeAddressObj, serializeData, TxBuilder, type UTxO,
} from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";
import { mintInitial, buildReferencePublication } from "../scripts/remote-preprod-build.js";
import {
  BlockfrostReader, OgmiosEvaluator, blockfrostBudget, ogmiosBudget, paymentKey, protocol, pureAda, reference, reserved,
} from "../scripts/remote-preprod-provider.js";
import { initialVaultData, VAULT_ABI_VERSION, vaultDeployment, type VaultPolicy } from "./vault/builders.js";
import { minswapV2AdapterDeployment, vaultSettingsDeployment } from "./vault/minswap-adapter.js";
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

  it("rejects ambiguous evaluation responses and malformed credentials", () => {
    const result = { EvaluationResult: { "mint:0": { memory: 1, steps: 2 } } };
    expect(blockfrostBudget({ result }).budget.mem).toBe(1);
    expect(() => blockfrostBudget({ error: {}, result })).toThrow();
    expect(() => blockfrostBudget({ result: { ...result, EvaluationFailure: {} } })).toThrow();
    expect(() => new BlockfrostReader("fixture", "authorization")).toThrow();
    expect(() => new BlockfrostReader("fixture\nheader")).toThrow();
    expect(() => new OgmiosEvaluator("")).toThrow();
  });

  it("checks Preprod genesis, paces requests and fails closed on rate limits or invalid JSON", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal("fetch", fetch);
    try {
      const reader = new BlockfrostReader("fixture", "project_id");
      fetch.mockResolvedValueOnce(Response.json({ network_magic: 1 }))
        .mockResolvedValueOnce(Response.json({ network_magic: 2 }))
        .mockResolvedValueOnce(new Response("fixture", { status: 429 }))
        .mockResolvedValueOnce(new Response("fixture"));
      await reader.verifyNetwork();
      expect(fetch.mock.calls[0][1].headers).toEqual({ project_id: "fixture" });
      const start = performance.now();
      await expect(reader.verifyNetwork()).rejects.toThrow("magic");
      expect(performance.now() - start).toBeGreaterThan(950);
      await expect(reader.verifyNetwork()).rejects.toThrow(/^Demeter Blockfrost HTTP 429$/);
      await expect(reader.verifyNetwork()).rejects.toThrow(/^Demeter Blockfrost unavailable or invalid JSON$/);
      expect(fetch).toHaveBeenCalledTimes(4);
      expect(JSON.stringify(reader)).toBe("{}");
    } finally {
      vi.unstubAllGlobals();
    }
  }, 15000);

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
      expect(url).toBe("https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0/utils/txs/evaluate/utxos?version=6");
      expect(init.headers).toEqual({ "dmtr-api-key": "preprodFixture", "Content-Type": "application/json" });
      expect(init.redirect).toBe("error");

      const ogmios = new OgmiosEvaluator("fixture-ogmios");
      fetch.mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: "mandate-preflight", result: { id: hash, slot: 1 } }));
      fetch.mockResolvedValueOnce(Response.json({ hash, slot: 2, time: Math.floor(Date.now() / 1000) }));
      await expect(ogmios.verifyTip(reader)).rejects.toThrow("Preprod");
      fetch.mockResolvedValueOnce(Response.json({ jsonrpc: "2.0", id: "mandate-preflight", result: [
        { validator: { purpose: "mint", index: 0 }, budget: { memory: 1, cpu: 2 } },
      ] }));
      await expect(ogmios.evaluateTx("84")).resolves.toEqual([{ tag: "MINT", index: 0, budget: { mem: 1, steps: 2 } }]);
      expect(fetch.mock.calls.at(-1)?.[0]).toBe("https://cardano-preprod-v6.ogmios-m1.dmtr.host");
      expect(fetch.mock.calls.at(-1)?.[1].headers).toEqual({
        "Content-Type": "application/json", "dmtr-api-key": "fixture-ogmios",
      });
      expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1].body)).method).toBe("evaluateTransaction");
    } finally {
      vi.unstubAllGlobals();
    }
  }, 15000);

  it("builds all five unsigned bodies and evaluates both real Plutus policies offline", async () => {
    const vaultSeed = funded(1, ownerAddress);
    const oracleSeed = funded(2, publisherAddress);
    const settingsSeed = funded(9, ownerAddress);
    const vaultCollateral = funded(6, ownerAddress, "10000000");
    const oracleCollateral = funded(7, publisherAddress, "10000000");
    const settingsDep = vaultSettingsDeployment(settingsSeed.input, owner, 0);
    const settingsRef = { policyId: settingsDep.policyId, tokenName: settingsDep.name };
    const vault = vaultDeployment(vaultSeed.input, settingsRef, 0);
    const oracle = oracleDeployment(oracleSeed.input, publisher, 0);
    const adapter = minswapV2AdapterDeployment(vault.policyId, vault.name, 0);
    const builder = new TxBuilder({
      network: "preprod",
      params: { ...DEFAULT_PROTOCOL_PARAMETERS, maxTxSize: 24576, coinsPerUtxoSize: 4310,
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
      adapterScript: adapter.policyId, orderScript: "cc".repeat(28), maxOracleAgeMs: 120000n,
      maxValidityMs: 60000n, maxOrderLifetimeMs: 300000n, maxSlippageBps: 100n, maxTradesPerDay: 4n,
      maxTradeLovelace: 1000000n, maxDailyLovelace: 4000000n, maxBatcherFeeLovelace: 2000000n,
      maxOrderDepositLovelace: 5000000n, minVaultLovelace: 2000000n, maxTradeBps: 1000n, cooldownMs: 1000n,
    };
    const publications = await Promise.all([vault, oracle, adapter].map((dep, i) =>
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
    const all = [...publications, ...deposits];
    const limits = { ...builder.params!, epoch: 331, maxTxExMem: "17500000", maxTxExSteps: "10000000000" };
    const fixtures = new Map<string, Buffer>();
    const json = (file: string, value: unknown) => fixtures.set(file, Buffer.from(JSON.stringify(value)));
    const ids = { ...historicalIds };
    const registry = {
      network: "preprod", networkMagic: 1, status: "unverified", abi: { vault: Number(VAULT_ABI_VERSION) },
      ownerHash: owner, oracleUpdater: publisher,
      settings: { policyId: settingsDep.policyId, tokenName: settingsDep.name, unit: settingsDep.unit },
      vault: { ...vault, seed: vaultSeed.input }, oracle: { ...oracle, seed: oracleSeed.input }, escrow: adapter,
      referenceScripts: Object.fromEntries(Object.entries({ vault, oracle, escrow: adapter })
        .map(([role, dep]) => [role, { hash: dep.policyId, outRef: null }])),
    };
    fixtures.set("commit", Buffer.from("65f82c4bfb407763dc37c55a624138c3d4c833b1\n"));
    fixtures.set("plutus.json", readFileSync("../blueprint/plutus.json"));
    for (const [role, dep] of Object.entries({ vault, oracle, escrow: adapter })) {
      json(role + ".plutus", { type: "PlutusScriptV3", cborHex: dep.script.code });
    }
    const startUtc = new Date(Number(time)).toISOString();
    json("deployment-registry.json", registry);
    json("mint-plan.json", { startUtc, synthetic: true,
      oracle: { asset: oracle.policyId + "." + oracle.name, lovelace: "5000000" },
      vault: { asset: vault.policyId + "." + vault.name, lovelace: "5000000" } });
    json("mint-redeemer.json", { constructor: 0, fields: [] });
    fixtures.set("oracle-datum.cbor", Buffer.from(oracleDatum, "hex"));
    fixtures.set("vault-datum.cbor", Buffer.from(vaultDatum, "hex"));
    const reserves = { vault: vaultSeed, oracle: oracleSeed, vaultCollateral, oracleCollateral,
      vaultFunding: funded(3, ownerAddress), oracleFunding: funded(4, ownerAddress), escrowFunding: funded(5, ownerAddress) };
    json("live-evidence.json", { network: "preprod", networkMagic: 1, evaluator: "Demeter Ogmios v6",
      observationSource: "SYNTHETIC-UNSIGNED-ONLY", reservedUtxos: reserves, protocol: limits,
      validity: { observedAt: startUtc, lower: from, mintUpper: from + 60, referenceUpper: from + 300 } });
    for (const [i, name] of (Object.keys(ids) as (keyof typeof ids)[]).entries()) {
      const { cbor, witnessCount, serializedBytes, witnessBytes, minimumFeeLovelace, surplusLovelace, ...original } = all[i];
      expect(witnessCount).toBe(1);
      expect(witnessBytes).toBe(106);
      expect(serializedBytes).toBe(original.unsignedBytes + witnessBytes);
      expect(minimumFeeLovelace).toBe(original.feeLovelace);
      expect(surplusLovelace).toBe("0");
      expect(deserializeTx(cbor).body().hash()).toBe(original.txId);
      expect(deserializeTx(cbor).witnessSet().vkeys()).toBeUndefined();
      ids[name] = original.txId;
      fixtures.set(name + ".unsigned.cbor", Buffer.from(cbor, "hex"));
      json(name + ".metrics.json", { ...original, maxMemory: limits.maxTxExMem, maxSteps: limits.maxTxExSteps });
      console.info("SYNTHETIC", name, original.unsignedBytes, serializedBytes, witnessBytes, minimumFeeLovelace);
    }
    json("candidate-registry.json", { ...registry, status: "unsigned-unconfirmed", candidates: ids });
    const dir = mkdtempSync(join(tmpdir(), "mandate-synthetic-fees-"));
    try {
      const manifest = [...fixtures].map(([key, bytes]) => {
        writeFileSync(join(dir, key), bytes);
        return createHash("sha256").update(bytes).digest("hex") + "  ./" + key + "\n";
      }).join("");
      const path = join(dir, "evidence.sha256");
      writeFileSync(path, manifest);
      expect(auditArtifacts(readArtifacts(dir), ids)).toHaveLength(5);
      for (const [key, bytes] of fixtures) expect(readFileSync(join(dir, key))).toEqual(bytes);
      expect(readFileSync(path, "utf8")).toBe(manifest);
      for (const invalid of ["../commit", "/commit", "plutus.json"]) {
        writeFileSync(path, manifest.replace("./commit", "./" + invalid));
        expect(() => readArtifacts(dir)).toThrow();
      }
      writeFileSync(path, manifest);
      const commit = join(dir, "commit");
      writeFileSync(commit, "tampered");
      expect(() => readArtifacts(dir)).toThrow();
      unlinkSync(commit);
      symlinkSync("mint-plan.json", commit);
      expect(() => readArtifacts(dir)).toThrow();
      unlinkSync(commit);
      expect(() => readArtifacts(dir)).toThrow();
    } finally { rmSync(dir, { recursive: true }); }
    const before = structuredClone([...fixtures].map(([key,b]) => [key, b.toString("hex")]));
    expect(auditArtifacts(fixtures, ids)).toHaveLength(5);
    expect([...fixtures].map(([key,b]) => [key, b.toString("hex")])).toEqual(before);
    expect(() => auditArtifacts(fixtures)).toThrow();
    for (const [file, field] of [["vault-mint.metrics.json","memory"],["mint-plan.json","synthetic"]]) {
      const bad = new Map(fixtures);
      bad.set(file, Buffer.from(JSON.stringify({ ...JSON.parse(bad.get(file)!.toString()), [field]: false })));
      expect(() => auditArtifacts(bad, ids)).toThrow();
    }
    const refHex = publications[0].cbor;
    const verify = (hex: string) => verifyEnvelope(hex, limits, reserves.vaultFunding);
    const tx = deserializeTx(refHex);
    const body = tx.body();
    body.setFee(body.fee() - 1n);
    tx.setBody(body);
    expect(() => verify(tx.toCbor())).toThrow("Insufficient encoded fee");
    expect(() => verify(refHex + "00")).toThrow();
    expect(() => verify("ff")).toThrow();
    for (const n of [1, 2]) {
      const pairs = Array.from({ length: n }, (_, i) =>
        "825820" + (i ? "02" : "01").repeat(32) + "5840" + "00".repeat(64)).join("");
      const extra = refHex.replace(/a0f5f6$/, "a100d901028" + n + pairs + "f5f6");
      expect(() => verify(extra)).toThrow();
    }
    expect(() => verifyEnvelope(refHex, limits, funded(3, ownerAddress, "200000001"))).toThrow();
    expect(() => verifyEnvelope(refHex, { ...limits, coinsPerUtxoSize: 999999 }, reserves.vaultFunding)).toThrow();
    expect(() => verifyEnvelope(deposits[0].cbor, { ...limits, collateralPercent: 200 }, oracleSeed, oracleCollateral)).toThrow();
    const refs = deserializeTx(refHex);
    const modified = refs.body();
    modified.setReferenceInputs(modified.inputs());
    refs.setBody(modified);
    expect(() => verify(refs.toCbor())).toThrow();
    expect(() => verifyEnvelope(refHex, { ...limits, maxTxSize: publications[0].signedSizeUpperEstimate - 1 },
      reserves.vaultFunding)).toThrow();
    expect(() => verifyEnvelope(deposits[0].cbor, { ...limits, maxTxExSteps: "1" }, oracleSeed, oracleCollateral)).toThrow();
    expect(() => verifyEnvelope(deposits[0].cbor, limits, oracleSeed, funded(7, publisherAddress, "1"))).toThrow();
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
