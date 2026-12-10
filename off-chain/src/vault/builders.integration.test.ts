import {
  type BuiltTx,
  deserializeDatum,
  mConStr0,
  MeshWallet,
  output,
  spend,
  TxBuilder,
  type UTxO,
  YaciProvider,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { resolveNetwork, waitForTx } from "../node.js";
import { VaultBuilders, vaultDeployment, type VaultPolicy } from "./builders.js";

const indexer = process.env.INDEXER_URL?.trim();
const admin = process.env.YACI_ADMIN_URL?.trim();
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
  await tx.sign();
  await tx.submit();
  await waitForTx(provider, tx.txHash);
  console.log(action, tx.txHash, "signed bytes", tx.signedTx!.length / 2, "ExUnits", tx.exUnits);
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

describe.runIf(Boolean(indexer && admin))("Vault identity on Yaci", () => {
  it("mints once, deposits, rejects a bad nonce on the node and burns to the fixed payout", async () => {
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
    const builders = new VaultBuilders(network, provider, wallet);
    const deployment = vaultDeployment(seed!.input, 0);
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
    };

    const lowerSlot = Number((await provider.get("blocks/latest")).slot);
    const create = await builders.create(deployment, seed!, payout, policy, { lovelace: 10_000_000n }, lowerSlot, lowerSlot + 120);
    await submitted(provider, "create", create);
    const initial = await liveVault(provider, deployment.address, deployment.unit, create.txHash);
    expect(deserializeDatum<{ fields: object[] }>(initial.output.plutusData!).fields[6]).toEqual({ int: 0n });
    const creationOutputs = await provider.fetchUTxOs(create.txHash);
    const mintedAmounts = creationOutputs.flatMap(({ output }) => output.amount)
      .filter(({ unit }) => unit === deployment.unit)
      .map(({ quantity }) => quantity);
    expect(mintedAmounts).toEqual(["1"]);

    const deposit = await builders.deposit(deployment, initial, { lovelace: 2_000_000n });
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
    await submitted(provider, "close", close);
    expect(await provider.fetchAddressUTxOs(deployment.address)).toEqual([]);
    expect((await provider.fetchUTxOs(close.txHash)).flatMap(({ output }) => output.amount)
      .some(({ unit }) => unit === deployment.unit)).toBe(false);
    const payoutOutputs = await provider.fetchAddressUTxOs(payout);
    expect(payoutOutputs).toHaveLength(1);
    expect(payoutOutputs[0].input.txHash).toBe(close.txHash);
    expect(payoutOutputs[0].output.amount).toEqual([{ unit: "lovelace", quantity: "12000000" }]);
  }, 240_000);
});
