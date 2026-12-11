import {
  type BuiltTx,
  deserializeAddress,
  deserializeDatum,
  guard,
  mConStr,
  mConStr0,
  MeshWallet,
  mint,
  output,
  resolveNativeScriptHash,
  serializeData,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
  type NetworkInput,
  validity,
  YaciProvider,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { resolveNetwork, waitForTx, waitUntil } from "../node.js";
import { escrowDeployment, VaultLifecycleBuilders } from "./lifecycle.js";
import { oracleDeployment, oracleFeedData } from "./oracle.js";
import { VaultAdminBuilders } from "./admin.js";
import { policyData, VaultBuilders, vaultDeployment, type VaultPolicy } from "./builders.js";

const indexer = process.env.INDEXER_URL?.trim();
const admin = process.env.YACI_ADMIN_URL?.trim();
const nextPrepareUrl = process.env.MANDATE_E2E_FRONTEND_URL;
const strict = process.env.CARDANO_INIT_REQUIRE_DEVNET === "1";

function assertLocal(endpoint: string) {
  const url = new URL(endpoint);
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Vault E2E requires a loopback Yaci endpoint");
  }
}

function ephemeralWords(): string[] {
  const brewed = MeshWallet.brew();
  return Array.isArray(brewed) ? brewed : brewed.split(" ");
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function faucet(provider: YaciProvider, owner: string, ada: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await provider.addressTopup(owner, ada);
      return;
    } catch (error) {
      // Yaci's shared faucet can select a recently consumed input while tests
      // run concurrently. Retry only its explicit temporary topup failure.
      if (attempt === 7 || !String(error).includes("Topup failed")) throw error;
      await delay(2000);
    }
  }
}

async function submitted(provider: YaciProvider, action: string, tx: BuiltTx) {
  if (!tx.signedTx) await tx.sign();
  await tx.submit();
  await waitForTx(provider, tx.txHash);
  console.log(action, tx.txHash, "signed bytes", tx.signedTx!.length / 2, "fee lovelace", tx.fee, "ExUnits", tx.exUnits);
}

async function liveVault(provider: YaciProvider, address: string, unit: string, txHash: string): Promise<UTxO> {
  const outputs = await provider.fetchAddressUTxOs(address);
  expect(outputs).toHaveLength(1);
  expect(outputs[0].input.txHash).toBe(txHash);
  expect(outputs[0].output.amount.filter((asset) => asset.unit === unit)).toEqual([
    { unit, quantity: "1" },
  ]);
  return outputs[0];
}

if (strict && Boolean(indexer) !== Boolean(admin)) {
  it("strict Vault integration has both Yaci endpoints", () => {
    throw new Error("Set INDEXER_URL and YACI_ADMIN_URL via the devnet integration recipe");
  });
}

async function compareWitness(action: string, inline: BuiltTx, referenced: BuiltTx) {
  await inline.sign();
  await referenced.sign();
  const inlineBytes = inline.signedTx!.length / 2;
  const referenceBytes = referenced.signedTx!.length / 2;
  expect(referenceBytes).toBeLessThan(inlineBytes);
  console.log("reference comparison", action, "inline", inlineBytes, inline.fee, inline.exUnits,
    "reference", referenceBytes, referenced.fee, referenced.exUnits);
}

async function requestNext(action: string, payer: MeshWallet, parameters: Record<string, unknown>, environment = "yaci-devnet") {
  assertLocal(nextPrepareUrl!);
  return fetch(new URL("/api/transactions/prepare", nextPrepareUrl!), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      uiAction: action, environment,
      parameters: { ...parameters, payerAddress: await payer.getChangeAddress() },
    }, (_, value) => typeof value === "bigint" ? value.toString() : value),
  });
}

async function prepareViaNext(
  provider: YaciProvider, network: NetworkInput, wallet: MeshWallet,
  action: string, parameters: Record<string, unknown>,
) {
  const response = await requestNext(action, wallet, parameters);
  const review = await response.json();
  expect(response.status, JSON.stringify(review)).toBe(200);
  expect(review.status).toBe("PREPARED_CBOR");
  expect(review.canSign).toBe(true);
  const transaction = await new TxBuilder({ provider, network }).fromCbor(review.unsignedCborHex);
  expect(transaction.txHash).toBe(review.txHash);
  expect(transaction.fee.toString()).toBe(review.estimatedFeeLovelace);
  expect(transaction.exUnits.mem.toString()).toBe(review.executionUnits.memory);
  expect(transaction.exUnits.steps.toString()).toBe(review.executionUnits.steps);
  await transaction.sign({ signers: wallet });
  console.log("NEXT_YACI_PREPARED", action, transaction.txHash);
  return transaction;
}

async function freshVault(useReference = false, throughNext = false) {
  assertLocal(indexer!);
  assertLocal(admin!);
  const provider = new YaciProvider(indexer!, admin!);
  const words = ephemeralWords();
  const wallet = new MeshWallet({
    networkId: 0, fetcher: provider, submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const owner = await wallet.getChangeAddress();
  const recipient = new MeshWallet({
    networkId: 0, fetcher: provider, submitter: provider,
    key: { type: "mnemonic", words: ephemeralWords() },
  });
  await recipient.init();
  const payout = await recipient.getChangeAddress();
  for (const amount of ["10", "1000", "1000"]) await faucet(provider, owner, amount);
  let funds = await provider.fetchAddressUTxOs(owner);
  for (let attempt = 0; funds.length < 3 && attempt < 20; attempt++) {
    await delay(1000);
    funds = await provider.fetchAddressUTxOs(owner);
  }
  expect(funds.length).toBeGreaterThanOrEqual(3);
  const seed = funds.find((utxo) =>
    utxo.output.amount.some((asset) => asset.unit === "lovelace" && asset.quantity === "1000000000"),
  );
  expect(seed).toBeDefined();
  const network = await resolveNetwork({
    network: "preview", networkId: 0, mnemonic: words,
    provider: { kind: "yaci", url: indexer!, adminUrl: admin! },
  }, provider);
  const deployment = vaultDeployment(seed!.input, 0);
  let reference: UTxO | undefined;
  if (useReference) {
    // Separate custody keeps the reference out of the payer's coin selection and payout assertions.
    const custodian = new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: ephemeralWords() },
    });
    await custodian.init();
    // Never consume the pinned seed to publish the reference.
    const funding = funds.find((utxo) => utxo.input.txHash !== seed!.input.txHash &&
      utxo.output.amount.some(({ unit, quantity }) => unit === "lovelace" && BigInt(quantity) > 100_000_000n));
    expect(funding).toBeDefined();
    const tx = await new TxBuilder({ provider, network }).build([
      spend.pubKey({ utxo: funding! }),
      output({
        address: await custodian.getChangeAddress(),
        value: { lovelace: 100_000_000n }, scriptRef: deployment.script,
      }),
    ], { payer: wallet });
    await submitted(provider, "publish custody reference", tx);
    reference = toMeshUtxo(tx.outputs[0]);
  }
  const builders = new VaultBuilders(network, provider, wallet, reference);
  const fixtureHash = "ab".repeat(28);
  // Future oracle/adapter fields are inert in M02-A. They only fix the datum ABI.
  const policy: VaultPolicy = {
    oracle: {
      policy: fixtureHash, name: "01", script: fixtureHash,
      updater: { kind: "key", hash: "cd".repeat(28) },
      offer: { policy: "", name: "" }, ask: { policy: "ef".repeat(28), name: "01" },
      offerDecimals: 6n, askDecimals: 6n,
    },
    adapterScript: fixtureHash, orderMarkerPolicy: fixtureHash,
    maxOracleAgeMs: 60_000n, maxValidityMs: 180_000n, maxOrderLifetimeMs: 60_000n,
    maxSlippageBps: 100n, maxTradesPerDay: 4n, maxTradeLovelace: 10_000_000n,
    maxDailyLovelace: 20_000_000n, maxBatcherFeeLovelace: 1_000_000n,
    maxOrderDepositLovelace: 2_000_000n, minVaultLovelace: 3_000_000n,
    maxTradeBps: 2500n, cooldownMs: 60_000n,
  };

  const lowerSlot = Number((await provider.get("blocks/latest")).slot);
  const capital = { lovelace: 10_000_000n };
  const create = throughNext
    ? await prepareViaNext(provider, network, wallet, "CreateVault", {
      seed: seed!.input, payout, policy, lovelace: capital.lovelace, lowerSlot, upperSlot: lowerSlot + 120,
    })
    : await builders.create(deployment, seed!, payout, policy, capital, lowerSlot, lowerSlot + 120);
  if (reference) {
    const inline = new VaultBuilders(network, provider, wallet);
    await compareWitness("create", await inline.create(
      deployment, seed!, payout, policy, capital, lowerSlot, lowerSlot + 120,
    ), create);
  }
  await submitted(provider, "create", create);
  const initial = await liveVault(provider, deployment.address, deployment.unit, create.txHash);
  return { provider, network, wallet, payout, builders, deployment, policy, create, initial, reference, vaultSeed: seed!.input };
}

describe.runIf(Boolean(indexer && admin))("Vault identity on Yaci", () => {
  it("mints once, deposits, rejects a bad nonce on the node and burns to the fixed payout", async () => {
    const { provider, network, wallet, payout, builders, deployment, create, initial } = await freshVault(true);
    const inline = new VaultBuilders(network, provider, wallet);
    expect(datumFields(initial)[6]).toEqual({ int: 0n });
    expect(datumFields(initial)[11]).toEqual({ constructor: 1n, fields: [] });
    const creationOutputs = await provider.fetchUTxOs(create.txHash);
    const mintedAmounts = creationOutputs.flatMap(({ output }) => output.amount)
      .filter(({ unit }) => unit === deployment.unit)
      .map(({ quantity }) => quantity);
    expect(mintedAmounts).toEqual(["1"]);

    const deposit = await builders.deposit(deployment, initial, { lovelace: 2_000_000n });
    await compareWitness("deposit", await inline.deposit(deployment, initial, { lovelace: 2_000_000n }), deposit);
    await submitted(provider, "deposit", deposit);
    const deposited = await liveVault(provider, deployment.address, deployment.unit, deposit.txHash);
    const depositedData = deserializeDatum<{ fields: object[] }>(deposited.output.plutusData!);
    expect(depositedData.fields[6]).toEqual({ int: 1n });

    // Deliberately skip only the local evaluator for this negative test, so
    // Yaci's submission node runs phase two on a fully signed bad transition.
    // Give the invalid script sufficient budget to reach its nonce check.
    const badNonce = [...depositedData.fields];
    badNonce[6] = { int: 3 };
    const unevaluated = new TxBuilder({ provider, network, evaluator: null });
    const invalid = await unevaluated.build([
      spend.plutus({
        utxo: deposited, script: deployment.script,
        redeemer: { data: mConStr0([]), exUnits: { mem: 2_000_000, steps: 500_000_000 } },
      }),
      output({
        address: deployment.address,
        value: { lovelace: 13_000_000n, [deployment.unit]: 1n },
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields: badNonce } } },
      }),
    ], { payer: wallet });
    await invalid.sign();
    const signed = invalid.signedTx;
    expect(signed).toBeDefined();
    await expect(provider.submitTx(signed!)).rejects.toThrow(/ScriptWitnessNotValidating|ValidationTagMismatch|script.*fail|plutus/i);
    console.log("invalid nonce rejected", invalid.txHash);
    await liveVault(provider, deployment.address, deployment.unit, deposit.txHash);

    const close = await builders.close(deployment, deposited, payout);
    await compareWitness("close", await inline.close(deployment, deposited, payout), close);
    await submitted(provider, "close", close);
    expect(await provider.fetchAddressUTxOs(deployment.address)).toEqual([]);
    expect((await provider.fetchUTxOs(close.txHash)).flatMap(({ output }) => output.amount)
      .some(({ unit }) => unit === deployment.unit)).toBe(false);
    const payoutOutputs = await provider.fetchAddressUTxOs(payout);
    expect(payoutOutputs).toHaveLength(1);
    expect(payoutOutputs[0].input.txHash).toBe(close.txHash);
    expect(payoutOutputs[0].output.amount).toEqual([{ unit: "lovelace", quantity: "12000000" }]);
  }, 240_000);

  it("registers an agent, rejects its policy update, revokes and recovers to the immutable payout", async () => {
    const { provider, network, wallet, payout, builders, deployment, policy, initial, reference } = await freshVault(true);
    const ownerAdmin = new VaultAdminBuilders(network, provider, wallet, reference);
    const inlineAdmin = new VaultAdminBuilders(network, provider, wallet);
    const agent = new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: ephemeralWords() },
    });
    await agent.init();
    const agentAddress = await agent.getChangeAddress();
    const key = deserializeAddress(agentAddress).pubKeyHash;
    for (const amount of ["10", "1000", "1000"]) await faucet(provider, agentAddress, amount);
    await expect.poll(async () => (await provider.fetchAddressUTxOs(agentAddress)).length).toBeGreaterThanOrEqual(3);

    const latest = await provider.get("blocks/latest");
    const lowerSlot = Number(latest.slot);
    const validUntilMs = BigInt(latest.time) * 1000n + 300_000n;
    const register = await ownerAdmin.setAgent(deployment, initial, { key, validUntilMs }, {
      lowerSlot, upperSlot: lowerSlot + 120,
    });
    await submitted(provider, "register", register);
    const registered = await liveVault(provider, deployment.address, deployment.unit, register.txHash);
    const registeredFields = datumFields(registered);
    expect(registeredFields[5]).toEqual({
      constructor: 0n, fields: [{ constructor: 0n, fields: [{ bytes: key }, { int: validUntilMs }] }],
    });
    expect(registeredFields[6]).toEqual({ int: 1n });

    const newPolicy: VaultPolicy = {
      ...policy, maxTradeBps: 1000n, maxSlippageBps: 50n, maxTradesPerDay: 2n,
      maxTradeLovelace: 4_000_000n, maxDailyLovelace: 5_000_000n, cooldownMs: 90_000n,
    };
    const update = await ownerAdmin.updatePolicy(deployment, registered, newPolicy);
    await submitted(provider, "update policy", update);
    const updated = await liveVault(provider, deployment.address, deployment.unit, update.txHash);
    const updatedFields = datumFields(updated);
    expect(updatedFields[3]).toEqual(deserializeDatum(serializeData(policyData(newPolicy))));
    expect(updatedFields[4]).toEqual({ int: 2n });
    expect(updatedFields[5]).toEqual(registeredFields[5]);
    expect(updatedFields.slice(7, 10)).toEqual(datumFields(initial).slice(7, 10));

    const forged = [...updatedFields];
    forged[3] = deserializeDatum(serializeData(policyData({ ...newPolicy, maxTradeBps: 5000n })));
    forged[4] = { int: 3n };
    forged[6] = { int: 3n };
    const unevaluated = new TxBuilder({ provider, network, evaluator: null });
    const invalid = await unevaluated.build([
      guard.pubKey({ keyHash: key }),
      spend.plutus({
        utxo: updated, script: deployment.script,
        redeemer: { data: mConStr(5, []), exUnits: { mem: 3_000_000, steps: 1_000_000_000 } },
      }),
      output({
        address: deployment.address,
        value: { lovelace: 10_000_000n, [deployment.unit]: 1n },
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields: forged } } },
      }),
    ], { payer: agent });
    await invalid.sign();
    expect(invalid.signedTx).toBeDefined();
    await expect(provider.submitTx(invalid.signedTx!)).rejects.toThrow(/ScriptWitnessNotValidating|ValidationTagMismatch|script.*fail|plutus/i);
    console.log("agent update rejected", invalid.txHash);
    await liveVault(provider, deployment.address, deployment.unit, update.txHash);

    const revoke = await ownerAdmin.revokeAgent(deployment, updated);
    await compareWitness("revoke", await inlineAdmin.revokeAgent(deployment, updated), revoke);
    await submitted(provider, "revoke", revoke);
    const revoked = await liveVault(provider, deployment.address, deployment.unit, revoke.txHash);
    const revokedFields = datumFields(revoked);
    expect(revokedFields.slice(4, 7)).toEqual<object[]>([
      { int: 3n }, { constructor: 1n, fields: [] }, { int: 3n },
    ]);

    const recover = await ownerAdmin.emergencyWithdraw(deployment, revoked, {
      payout, amount: { lovelace: 4_000_000n },
    });
    await submitted(provider, "recover", recover);
    const remainder = await liveVault(provider, deployment.address, deployment.unit, recover.txHash);
    const remainderFields = datumFields(remainder);
    expect(remainderFields[6]).toEqual({ int: 4n });
    expect(remainderFields.slice(7)).toEqual(revokedFields.slice(7));
    expect((await provider.fetchAddressUTxOs(payout)).map((utxo) => utxo.output.amount)).toEqual([
      [{ unit: "lovelace", quantity: "4000000" }],
    ]);

    const close = await builders.close(deployment, remainder, payout);
    await submitted(provider, "admin flow close", close);
    expect(await provider.fetchAddressUTxOs(deployment.address)).toEqual([]);
    const closingOutputs = await provider.fetchUTxOs(close.txHash);
    expect(closingOutputs.flatMap(({ output }) => output.amount).some(({ unit }) => unit === deployment.unit)).toBe(false);
    expect((await provider.fetchAddressUTxOs(payout)).find((utxo) => utxo.input.txHash === close.txHash)?.output.amount)
      .toEqual([{ unit: "lovelace", quantity: "6000000" }]);
  }, 240_000);
  it("publishes and refreshes the authenticated oracle NFT", async () => {
    const { provider, network, wallet, policy } = await freshVault();
    const address = await wallet.getChangeAddress();
    const updater = deserializeAddress(address).pubKeyHash;
    const funding = (await provider.fetchAddressUTxOs(address)).find((utxo) =>
      utxo.output.amount.some(({ unit, quantity }) => unit === "lovelace" && BigInt(quantity) > 20_000_000n),
    );
    expect(funding).toBeDefined();
    const feed = oracleDeployment(funding!.input, updater, 0);
    const txBuilder = new TxBuilder({ provider, network });
    const windowAtTip = async () => {
      const lower = Number((await provider.get("blocks/latest")).slot);
      return {
        observedAtMs: BigInt(txBuilder.timeAt(lower)),
        window: validity({ invalidBefore: lower, invalidHereafter: lower + 90 }),
      };
    };
    const first = await windowAtTip();
    const observation = {
      ...policy.oracle, numerator: 163n, denominator: 250n, sequence: 0n,
      observedAtMs: first.observedAtMs,
    };
    const feedOutput = (price: typeof observation) => output({
      address: feed.address,
      value: { lovelace: 4_000_000n, [feed.unit]: 1n },
      datum: { type: "inline", data: oracleFeedData(updater, price) },
    });
    const publish = await txBuilder.build([
      guard.pubKey({ keyHash: updater }), spend.pubKey({ utxo: funding! }), first.window,
      mint.plutus({ script: feed.script, redeemer: { data: mConStr0([]) }, assets: { [feed.name]: 1n } }),
      feedOutput(observation),
    ], { payer: wallet });
    await submitted(provider, "oracle publish", publish);
    const live = await liveVault(provider, feed.address, feed.unit, publish.txHash);
    expect(datumFields(live)).toEqual(datumFieldsFromData(oracleFeedData(updater, observation)));
    const second = await windowAtTip();
    const refreshed = {
      ...observation, numerator: 161n, sequence: 1n, observedAtMs: second.observedAtMs,
    };
    const update = await txBuilder.build([
      guard.pubKey({ keyHash: updater }), second.window,
      spend.plutus({ utxo: live, script: feed.script, redeemer: { data: mConStr0([]) } }),
      feedOutput(refreshed),
    ], { payer: wallet });
    await submitted(provider, "oracle refresh", update);
    const next = await liveVault(provider, feed.address, feed.unit, update.txHash);
    expect(datumFields(next)).toEqual(datumFieldsFromData(oracleFeedData(updater, refreshed)));
  }, 240_000);

  it.each(["test escrow", "SIMULATED DEX"] as const)("settles and cancels after revocation via %s", async (mode) => {
    const simulated = mode === "SIMULATED DEX";
    const throughNext = simulated && Boolean(nextPrepareUrl);
    const { provider, network, wallet, payout, builders, deployment, policy, initial, vaultSeed } =
      await freshVault(false, throughNext);
    const owner = await wallet.getChangeAddress();
    const ownerKey = deserializeAddress(owner).pubKeyHash;
    const maker = simulated ? new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: ephemeralWords() },
    }) : wallet;
    if (simulated) await maker.init();
    const makerAddress = await maker.getChangeAddress();
    if (simulated) {
      for (const amount of ["10", "1000", "1000"]) await faucet(provider, makerAddress, amount);
      await expect.poll(async () => (await provider.fetchAddressUTxOs(makerAddress)).length)
        .toBeGreaterThanOrEqual(3);
    }
    const makerScript = { type: "sig", keyHash: deserializeAddress(makerAddress).pubKeyHash } as const;
    const quoteName = "746573742d71756f7465";
    const quote = { policy: resolveNativeScriptHash(makerScript), name: quoteName };
    const quoteUnit = quote.policy + quote.name;
    const ada = { policy: "", name: "" };
    const adapter = escrowDeployment(0);
    const txBuilder = new TxBuilder({ provider, network });
    const tip = async () => Number((await provider.get("blocks/latest")).slot);
    const reference = await txBuilder.build([
      output({ address: payout, value: { lovelace: 100_000_000n }, scriptRef: deployment.script }),
    ], { payer: wallet });
    await submitted(provider, "vault reference", reference);
    const scriptOutput = toMeshUtxo(reference.outputs[0]);
    const referenceParameters = {
      seed: vaultSeed, vaultReference: { address: scriptOutput.output.address, ref: scriptOutput.input },
    };
    const prepare = (action: string, payer: MeshWallet, parameters: Record<string, unknown>, direct: () => Promise<BuiltTx>) =>
      throughNext ? prepareViaNext(provider, network, payer, action, { ...referenceParameters, ...parameters }) : direct();

    const quoteSupply = simulated ? 24_750_000n : 20_000_000n;
    const supply = await txBuilder.build([
      mint.native({ script: makerScript, assets: { [quoteName]: quoteSupply } }),
      output({
        address: makerAddress,
        value: { lovelace: simulated ? 20_000_000n : 5_000_000n, [quoteUnit]: quoteSupply },
      }),
    ], { payer: maker });
    await submitted(provider, "test token mint", supply);
    const publisher = throughNext ? new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: ephemeralWords() },
    }) : wallet;
    if (throughNext) await publisher.init();
    const publisherAddress = await publisher.getChangeAddress();
    const publisherKey = deserializeAddress(publisherAddress).pubKeyHash;
    if (throughNext) {
      expect(publisherKey).not.toBe(ownerKey);
      for (const amount of ["10", "1000", "1000"]) await faucet(provider, publisherAddress, amount);
      await expect.poll(async () => (await provider.fetchAddressUTxOs(publisherAddress)).length)
        .toBeGreaterThanOrEqual(3);
    }
    const seed = (await provider.fetchAddressUTxOs(publisherAddress)).find((candidate) =>
      candidate.input.txHash !== reference.txHash && candidate.output.amount.some(({ unit, quantity }) =>
        unit === "lovelace" && BigInt(quantity) > 20_000_000n),
    );
    expect(seed).toBeDefined();
    const feed = oracleDeployment(seed!.input, publisherKey, 0);
    const publishSlot = await tip();
    const observation = {
      offer: ada, ask: quote, offerDecimals: 6n, askDecimals: 6n,
      numerator: 1n, denominator: 1n, sequence: 0n,
      observedAtMs: BigInt(txBuilder.timeAt(publishSlot)),
    };
    const publish = await txBuilder.build([
      spend.pubKey({ utxo: seed! }), guard.pubKey({ keyHash: publisherKey }),
      validity({ invalidBefore: publishSlot, invalidHereafter: publishSlot + 90 }),
      mint.plutus({ script: feed.script, redeemer: { data: mConStr0([]) }, assets: { [feed.name]: 1n } }),
      output({
        address: feed.address, value: { lovelace: 4_000_000n, [feed.unit]: 1n },
        datum: { type: "inline", data: oracleFeedData(publisherKey, observation) },
      }),
    ], { payer: publisher });
    await submitted(provider, "trade oracle publish", publish);
    const oracle = await liveVault(provider, feed.address, feed.unit, publish.txHash);

    const adminBuilders = new VaultAdminBuilders(network, provider, wallet, scriptOutput);
    const tradePolicy = {
      ...policy, adapterScript: adapter.policyId, orderMarkerPolicy: adapter.policyId,
      oracle: {
        policy: feed.policyId, name: feed.name, script: feed.policyId, updater: { kind: "key" as const, hash: publisherKey },
        offer: ada, ask: quote, offerDecimals: 6n, askDecimals: 6n,
      },
      maxOracleAgeMs: 300_000n, cooldownMs: 0n, maxTradesPerDay: 2n,
    };
    const update = await prepare("UpdatePolicy", wallet, { vaultRef: initial.input, policy: tradePolicy },
      () => adminBuilders.updatePolicy(deployment, initial, tradePolicy));
    await submitted(provider, "trade configure", update);
    const configured = await liveVault(provider, deployment.address, deployment.unit, update.txHash);
    const deposit = await prepare("Deposit", wallet, { vaultRef: configured.input, lovelace: 40_000_000n },
      () => builders.deposit(deployment, configured, { lovelace: 40_000_000n }));
    await submitted(provider, "trade deposit", deposit);
    const deposited = await liveVault(provider, deployment.address, deployment.unit, deposit.txHash);

    const agent = new MeshWallet({
      networkId: 0, fetcher: provider, submitter: provider,
      key: { type: "mnemonic", words: ephemeralWords() },
    });
    await agent.init();
    const agentAddress = await agent.getChangeAddress();
    for (const amount of ["10", "1000", "1000"]) await faucet(provider, agentAddress, amount);
    await expect.poll(async () => (await provider.fetchAddressUTxOs(agentAddress)).length).toBeGreaterThanOrEqual(3);
    const registrationSlot = await tip();
    const agentKey = deserializeAddress(agentAddress).pubKeyHash;
    const validUntilMs = BigInt(txBuilder.timeAt(registrationSlot + 360));
    const registration = { lowerSlot: registrationSlot, upperSlot: registrationSlot + 90 };
    const enroll = await prepare("RegisterAgent", wallet, {
      vaultRef: deposited.input, agentKey, validUntilMs, ...registration,
    }, () => adminBuilders.setAgent(deployment, deposited, { key: agentKey, validUntilMs }, registration));
    await submitted(provider, "trade register", enroll);
    const idle = await liveVault(provider, deployment.address, deployment.unit, enroll.txHash);
    if (throughNext) {
      const bad = await requestNext("RevokeAgent", agent, { ...referenceParameters, vaultRef: idle.input });
      expect(bad.status).toBe(422);
      expect((await bad.json()).unsignedCborHex).toBeNull();
      const blocked = await requestNext("RevokeAgent", wallet, { ...referenceParameters, vaultRef: idle.input }, "preprod");
      expect((await blocked.json()).unsignedCborHex).toBeNull();
      await liveVault(provider, deployment.address, deployment.unit, enroll.txHash);
      console.log("NEXT_YACI_REJECTED unauthorized revoke and Preprod preparation");
    }
    const agentOrders = new VaultLifecycleBuilders(network, provider, agent, adapter, scriptOutput);
    const ownerOrders = new VaultLifecycleBuilders(network, provider, wallet, adapter, scriptOutput);
    const begin = async (input: UTxO, name: string) => {
      const lowerSlot = await tip();
      const last = datumFields(input)[11] as { fields: { int: bigint }[] };
      await waitUntil(provider, Number(last.fields[0]?.int ?? 0n));
      const start = Math.max(lowerSlot, await tip());
      const deadlineSlot = start + 35;
      const intent = {
        oracle, offer: ada, ask: quote, offered: 4_000_000n, minimum: 3_960_000n,
        lowerSlot: start, upperSlot: start + 12,
        deadlineMs: BigInt(txBuilder.timeAt(deadlineSlot)),
        intentExpiryMs: BigInt(txBuilder.timeAt(start + 12)),
      };
      const submit = await prepare("SubmitRebalance", agent, {
        ...intent, vaultRef: input.input, oracle: { address: oracle.output.address, ref: oracle.input },
      }, () => agentOrders.submit(deployment, input, intent));
      await submitted(provider, name, submit);
      const pending = await liveVault(provider, deployment.address, deployment.unit, submit.txHash);
      const orders = await provider.fetchAddressUTxOs(adapter.address);
      expect(orders).toHaveLength(1);
      expect(orders[0].input.txHash).toBe(submit.txHash);
      expect(orders[0].output.amount.find(({ unit }) => unit === "lovelace")?.quantity).toBe("4000000");
      return { pending, locked: orders[0], deadlineSlot };
    };
    const first = await begin(idle, "order one submit");
    const fillSlot = await tip();
    const window = { lowerSlot: fillSlot, upperSlot: first.deadlineSlot };
    const pool = { ref: toMeshUtxo(supply.outputs[0]).input, feeBps: 30n };
    const makerOrders = new VaultLifecycleBuilders(network, provider, maker, adapter, scriptOutput);
    const settle = simulated
      ? await prepare("SettleRebalance", maker, {
        ...window, vaultRef: first.pending.input, escrowRef: first.locked.input,
        poolRef: pool.ref, poolFeeBps: pool.feeBps,
      }, () => makerOrders.settleSimulated(deployment, first.pending, first.locked, window, pool))
      : await ownerOrders.settle(deployment, first.pending, first.locked, window, 3_960_000n);
    await submitted(provider, simulated ? "SIMULATED DEX settle" : "order one settle", settle);
    const settled = await liveVault(provider, deployment.address, deployment.unit, settle.txHash);
    expect(await provider.fetchAddressUTxOs(adapter.address)).toEqual([]);
    expect(settled.output.amount.find(({ unit }) => unit === quoteUnit)?.quantity)
      .toBe(simulated ? "4114682" : "3960000");
    if (simulated) {
      const reserves = (await provider.fetchAddressUTxOs(makerAddress)).find(({ input, output }) =>
        input.txHash === settle.txHash && output.amount.some(({ unit }) => unit === quoteUnit),
      );
      expect(reserves).toBeDefined();
      expect(reserves!.output.amount.find(({ unit }) => unit === "lovelace")?.quantity).toBe("24000000");
      expect(reserves!.output.amount.find(({ unit }) => unit === quoteUnit)?.quantity).toBe("20635318");
      expect(settled.output.amount.find(({ unit }) => unit === "lovelace")?.quantity).toBe("46000000");
      console.log("SIMULATED DEX reconciled", JSON.stringify({
        vaultBefore: idle.output.amount, vaultPending: first.pending.output.amount,
        vaultSettled: settled.output.amount, poolAfter: reserves!.output.amount,
      }));
      expect((await provider.fetchAddressUTxOs(makerAddress)).some(({ input }) =>
        input.txHash === pool.ref.txHash && input.outputIndex === pool.ref.outputIndex,
      )).toBe(false);
      await expect(makerOrders.settleSimulated(deployment, first.pending, first.locked, window, pool))
        .rejects.toThrow("reserve UTxO unavailable");
    }
    const second = await begin(settled, "order two submit");
    const revoke = await prepare("RevokeAgent", wallet, { vaultRef: second.pending.input },
      () => adminBuilders.revokeAgent(deployment, second.pending));
    await submitted(provider, "order two revoke", revoke);
    const revoked = await liveVault(provider, deployment.address, deployment.unit, revoke.txHash);
    expect((await provider.fetchAddressUTxOs(adapter.address))[0].input).toEqual(second.locked.input);
    expect(datumFields(revoked)[10]).toEqual(datumFields(second.pending)[10]);
    await waitUntil(provider, txBuilder.timeAt(second.deadlineSlot));
    const cancelSlot = await tip();
    const cancelWindow = { lowerSlot: cancelSlot, upperSlot: cancelSlot + 90 };
    const cancel = await prepare("CancelRebalance", wallet, {
      vaultRef: revoked.input, escrowRef: second.locked.input, ...cancelWindow,
    }, () => ownerOrders.cancel(deployment, revoked, second.locked, cancelWindow));
    await submitted(provider, "order two cancel", cancel);
    const refunded = await liveVault(provider, deployment.address, deployment.unit, cancel.txHash);
    expect(await provider.fetchAddressUTxOs(adapter.address)).toEqual([]);
    expect(refunded.output.amount).toEqual(settled.output.amount);
    if (simulated) {
      expect((await provider.fetchAddressUTxOs(makerAddress)).some(({ input, output }) =>
        input.txHash === settle.txHash &&
        output.amount.some(({ unit, quantity }) => unit === quoteUnit && quantity === "20635318"),
      )).toBe(true);
    }
    expect(refunded.output.amount.find(({ unit }) => unit === "lovelace")?.quantity).toBe("46000000");
    const final = datumFields(refunded);
    expect(final[8]).toEqual({ int: 2n });
    expect(final[9]).toEqual({ int: 8_000_000n });
    expect(final[10]).toEqual({ constructor: 0n, fields: [] });
    expect(final[11]).toEqual(datumFields(second.pending)[11]);
    if (throughNext) {
      const recovery = await prepareViaNext(provider, network, wallet, "EmergencyWithdraw", {
        ...referenceParameters, vaultRef: refunded.input, payout, lovelace: 2_000_000n,
      });
      await submitted(provider, "NEXT owner recovery", recovery);
      const remainder = await liveVault(provider, deployment.address, deployment.unit, recovery.txHash);
      expect(remainder.output.amount.find(({ unit }) => unit === "lovelace")?.quantity).toBe("44000000");
      expect(remainder.output.amount.find(({ unit }) => unit === quoteUnit)?.quantity).toBe("4114682");
      const payoutValue = async (txHash: string) => {
        const paid = (await provider.fetchUTxOs(txHash)).find(({ output }) => output.address === payout);
        return Object.fromEntries((paid?.output.amount ?? []).map(({ unit, quantity }) => [unit, quantity]));
      };
      expect(await payoutValue(recovery.txHash)).toEqual({ lovelace: "2000000" });
      const close = await prepareViaNext(provider, network, wallet, "CloseVault", {
        ...referenceParameters, vaultRef: remainder.input, payout,
      });
      await submitted(provider, "NEXT owner close", close);
      expect(await provider.fetchAddressUTxOs(deployment.address)).toEqual([]);
      expect(await payoutValue(close.txHash)).toEqual({ lovelace: "44000000", [quoteUnit]: "4114682" });
    }
  }, 240_000);

});

function datumFields(utxo: UTxO): object[] {
  return deserializeDatum<{ fields: object[] }>(utxo.output.plutusData!).fields;
}

function datumFieldsFromData(data: ReturnType<typeof oracleFeedData>) {
  return deserializeDatum<{ fields: object[] }>(serializeData(data)).fields;
}
