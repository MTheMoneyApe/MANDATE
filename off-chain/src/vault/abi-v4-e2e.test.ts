import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  deserializeDatum,
  guard,
  mConStr,
  mConStr0,
  mConStr1,
  MeshWallet,
  mint,
  output,
  pubKeyAddress,
  referenceInput,
  resolveNativeScriptHash,
  resolveScriptRef,
  serializeAddressObj,
  serializeData,
  spend,
  toMeshUtxo,
  TxBuilder,
  validity,
  YaciProvider,
  type BuiltTx,
  type UTxO,
} from "@meshsdk/core";
import { expect, it } from "vitest";
import { waitForTx } from "../node.js";
import { resolveYaciNetwork } from "../yaci-network.js";
import { VaultAdminBuilders } from "./admin.js";
import {
  buildCancelRebalanceTx,
  buildSettleRebalanceTx,
  buildSubmitRebalanceTx,
  initialVaultData,
  valueOf,
  VaultBuilders,
  vaultDeployment,
  vaultScriptSource,
  type VaultPolicy,
} from "./builders.js";
import {
  addressData,
  assetData,
  MinswapV2Adapter,
  minswapOrderDatumData,
  orderId,
  outRefData,
  pendingOrderData,
  vaultSettingsData,
  type OrderCanceller,
} from "./minswap-adapter.js";
import { oracleDeployment, oracleFeedData } from "./oracle.js";

const offer = { policy: "", name: "" };
const offered = 120_000_000n;
const minimum = 77_457_600n;
const fee = 700_000n;
const deposit = 2_000_000n;
const settingsName = "73657474696e6773";
const ref = (byte: string) => ({ txHash: byte.repeat(32), outputIndex: 0 });
const addr = (hash: string) => serializeAddressObj(pubKeyAddress(hash), 0);
const amount = (lovelace: bigint) => [{ unit: "lovelace", quantity: String(lovelace) }];
const inline = (data: ReturnType<typeof mConStr0>) => ({ type: "inline" as const, data });
const observation = (ask: typeof offer, observedAtMs: bigint) => ({
  offer,
  ask,
  offerDecimals: 6n,
  askDecimals: 6n,
  numerator: 163n,
  denominator: 250n,
  observedAtMs,
  sequence: 0n,
});
function config(
  deployment: ReturnType<typeof vaultDeployment>,
  oracle: ReturnType<typeof oracleDeployment>,
  updaterKey: string,
  orderScript: string,
  ask: typeof offer,
  cap = 900_000n,
) {
  const adapter = new MinswapV2Adapter(deployment.policyId, deployment.name, orderScript, 0);
  const entry = {
    policy: oracle.policyId,
    name: oracle.name,
    script: oracle.policyId,
    updater: { kind: "key" as const, hash: updaterKey },
  };
  const settings = {
    pauseProtocol: false,
    globalMaxBatcherFeeLovelace: cap,
    authorizedOracles: [entry],
  };
  const settingsDatum = mConStr0([vaultSettingsData(settings), mConStr1([]), mConStr1([])]);
  const policy: VaultPolicy = {
    oracle: { ...entry, offer, ask, offerDecimals: 6n, askDecimals: 6n },
    adapterScript: adapter.adapter.scriptHash,
    orderScript,
    maxOracleAgeMs: 300_000n,
    maxValidityMs: 30_000n,
    maxOrderLifetimeMs: 120_000n,
    maxSlippageBps: 100n,
    maxTradesPerDay: 4n,
    maxTradeLovelace: offered,
    maxDailyLovelace: 4n * offered,
    maxBatcherFeeLovelace: 1_000_000n,
    maxOrderDepositLovelace: deposit,
    minVaultLovelace: 4_000_000n,
    maxTradeBps: 2500n,
    cooldownMs: 1000n,
  };
  return { adapter, settings, settingsDatum, policy };
}
type Field = { constructor: bigint; fields: Field[]; bytes: string; int: bigint };
const fields = (u: UTxO) => deserializeDatum<Field>(u.output.plutusData!).fields;
function labeled(tx: BuiltTx, label: string) {
  const selected = tx.outputs.filter((o) => o.label === label);
  expect(selected).toHaveLength(1);
  return toMeshUtxo(selected[0]);
}
function checkVault(u: UTxO, unit: string, nonce: bigint, status: bigint) {
  expect(u.output.amount.filter((a) => a.unit === unit)).toEqual([{ unit, quantity: "1" }]);
  const d = fields(u);
  expect([d[0].int, d[6].int, d[10].constructor]).toEqual([4n, nonce, status]);
}
function checkOrder(tx: BuiltTx, p: Parameters<typeof buildSubmitRebalanceTx>[0]) {
  const pending = labeled(tx, "vault");
  const order = labeled(tx, "order");
  const old = fields(p.vaultUtxo);
  checkVault(pending, p.deployment.unit, old[6].int + 1n, 1n);
  expect(tx.referenceInputs.map((i) => toMeshUtxo(i).input)).toEqual(
    expect.arrayContaining([p.oracleUtxo.input, p.settingsUtxo.input]),
  );
  expect(order.output.address).toBe(p.adapter.orderAddress);
  expect(order.output.amount).toEqual(amount(offered + fee + deposit));
  const d = fields(order);
  const receiver = deserializeDatum(serializeData(addressData(p.adapter.adapter.address)));
  expect(d.slice(4, 6)).toEqual([receiver, receiver]);
  expect(d[6]).toEqual({ constructor: 1n, fields: [{ bytes: p.adapter.adapter.scriptHash }] });
  expect(d[9]).toEqual(fields(pending)[10].fields[0]);
  expect(d[9].fields[0].bytes).toBe(orderId(p.vaultUtxo.input, old[6].int));
  expect([2, 3, 4, 5, 6, 7, 8].map((i) => d[9].fields[i].int)).toEqual([
    offered,
    minimum,
    p.deadlineMs,
    old[6].int,
    0n,
    fee,
    deposit,
  ]);
  expect(tx.prototype.body.required_signers).toContain(fields(p.vaultUtxo)[5].fields[0].fields[0].bytes);
  const oldAda = BigInt(p.vaultUtxo.output.amount.find((a) => a.unit === "lovelace")!.quantity);
  expect(pending.output.amount).toContainEqual(amount(oldAda - offered - fee - deposit)[0]);
  return { pending, order };
}
function checkExit(tx: BuiltTx, pending: UTxO, result: UTxO, unit: string) {
  expect(tx.inputs.map((i) => toMeshUtxo(i).input)).toEqual(
    expect.arrayContaining([pending.input, result.input]),
  );
  expect(tx.outputs.some((o) => o.address === result.output.address)).toBe(false);
  const idle = labeled(tx, "vault");
  const before = fields(pending);
  checkVault(idle, unit, before[6].int + 1n, 0n);
  expect(fields(idle)).toEqual(
    before.map((v, i) =>
      i === 6 ? { int: v.int + 1n } : i === 10 ? { constructor: 0n, fields: [] } : v,
    ),
  );
  const balances = (u: UTxO) =>
    Object.fromEntries(u.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
  const expected = balances(pending);
  for (const [k, v] of Object.entries(balances(result))) expected[k] = (expected[k] ?? 0n) + v;
  expect(balances(idle)).toEqual(expected);
}

const endpoint = process.env.M11G8_YACI;
it.skipIf(!endpoint)(
  "Yaci only: SIMULATED DEX settles, refunds owner and refunds keeper after revocation",
  async () => {
    if (!endpoint || !/^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/$/.test(endpoint))
      throw Error("local Yaci only");
    const provider = new YaciProvider(endpoint, "http://127.0.0.1:10000");
    const network = await resolveYaciNetwork(provider);
    const builder = new TxBuilder({ provider, network });
    const tip = async () => Number((await provider.get("blocks/latest")).slot);
    async function account() {
      const words = MeshWallet.brew();
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: Array.isArray(words) ? words : words.split(" ") },
      });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      for (const [i, n] of ["10", "1500", "1000"].entries()) {
        await provider.addressTopup(address, n);
        await expect
          .poll(async () => (await provider.fetchAddressUTxOs(address)).length, { timeout: 20000 })
          .toBeGreaterThan(i);
      }
      const keyHash = deserializeAddress(address).pubKeyHash;
      const seed = (await provider.fetchAddressUTxOs(address)).find((u) =>
        u.output.amount.some((a) => a.quantity === "1500000000"),
      )!;
      return { wallet, address, keyHash, seed };
    }
    async function send(label: string, tx: BuiltTx) {
      if (!tx.signedTx) await tx.sign();
      await tx.submit();
      await waitForTx(provider, tx.txHash);
      console.log(label, tx.txHash, tx.signedTx!.length / 2, tx.fee, tx.exUnits);
    }
    async function read(tx: BuiltTx, label: string) {
      const target = labeled(tx, label);
      const found = (await provider.fetchAddressUTxOs(target.output.address)).find(
        (u) => u.input.txHash === tx.txHash && u.input.outputIndex === target.input.outputIndex,
      );
      expect(found).toBeDefined();
      return found!;
    }
    const owner = await account();
    const agent = await account();
    const maker = await account();
    const keeper = await account();
    const issuer = { type: "sig", keyHash: keeper.keyHash } as const;
    const batcher = { type: "sig", keyHash: maker.keyHash } as const;
    const settingsRef = { policyId: resolveNativeScriptHash(issuer), tokenName: settingsName };
    const ask = { policy: settingsRef.policyId, name: "41424934" };
    const quote = ask.policy + ask.name;
    const deployment = vaultDeployment(owner.seed.input, settingsRef, 0);
    const oracle = oracleDeployment(maker.seed.input, maker.keyHash, 0);
    const { adapter, settings, settingsDatum, policy } = config(
      deployment,
      oracle,
      maker.keyHash,
      resolveNativeScriptHash(batcher),
      ask,
    );
    const supply = await builder.build(
      [
        mint.native({ script: issuer, assets: { [settingsName]: 1n, [ask.name]: minimum } }),
        output({
          label: "settings",
          address: addr(owner.keyHash),
          datum: inline(settingsDatum),
          value: { lovelace: 5_000_000n, [settingsRef.policyId + settingsName]: 1n },
        }),
        output({
          label: "stock",
          address: maker.address,
          value: { lovelace: 5_000_000n, [quote]: minimum },
        }),
      ],
      { payer: keeper.wallet },
    );
    await send("supply", supply);
    const reference = await builder.build(
      [
        output({
          label: "ref",
          address: addr(owner.keyHash),
          scriptRef: deployment.script,
          value: { lovelace: 110_000_000n },
        }),
      ],
      { payer: { changeAddress: addr(keeper.keyHash), utxos: await keeper.wallet.getUtxos() } },
    );
    await reference.sign({ signers: keeper.wallet });
    await send("ref", reference);
    const settingsUtxo = await read(supply, "settings");
    const vaultReference = labeled(reference, "ref");
    const start = await tip();
    const publish = await builder.build(
      [
        spend.pubKey({ utxo: maker.seed }),
        guard.pubKey({ keyHash: maker.keyHash }),
        validity({ invalidBefore: start, invalidHereafter: start + 30 }),
        mint.plutus({
          script: oracle.script,
          redeemer: { data: mConStr0([]) },
          assets: { [oracle.name]: 1n },
        }),
        output({
          label: "feed",
          address: oracle.address,
          value: { lovelace: 5_000_000n, [oracle.unit]: 1n },
          datum: inline(oracleFeedData(maker.keyHash, observation(ask, BigInt(builder.timeAt(start))))),
        }),
      ],
      { payer: maker.wallet },
    );
    await send("oracle", publish);
    const oracleUtxo = await read(publish, "feed");
    const vault = new VaultBuilders(network, provider, owner.wallet, vaultReference);
    const admin = new VaultAdminBuilders(network, provider, owner.wallet, vaultReference);
    const slot = await tip();
    const create = await vault.create(
      deployment,
      owner.seed,
      owner.address,
      policy,
      { lovelace: 800_000_000n },
      slot,
      slot + 25,
    );
    await send("create", create);
    const enroll = await admin.setAgent(
      deployment,
      await read(create, "vault"),
      { key: agent.keyHash, validUntilMs: BigInt(builder.timeAt(slot + 600)) },
      { lowerSlot: slot, upperSlot: slot + 30 },
    );
    await send("register", enroll);
    let idle = await read(enroll, "vault");

    // On-chain adversarial rejection proofs (M11-G.8b):
    // Bypass buildSubmitRebalanceTx / adapter.buildOrderDatum off-chain guardrails and
    // local evaluation (evaluator: null) so the signed malicious txs hit the live Yaci
    // cardano-node Plutus V3 evaluator directly and are rejected by vault.ak on-chain.
    const rawBuilder = new TxBuilder({ provider, network, evaluator: null });
    async function submitRawAdversarial(
      label: string,
      overrides: {
        expectedMinOut?: bigint;
        batcherFeeLovelace?: bigint;
        canceller?: OrderCanceller;
      },
    ) {
      const advMinimum = overrides.expectedMinOut ?? minimum;
      const advFee = overrides.batcherFeeLovelace ?? fee;
      const advCanceller: OrderCanceller = overrides.canceller ?? {
        kind: "adapter",
        scriptHash: adapter.adapter.scriptHash,
      };
      const advLowerSlot = await tip();
      const advUpperSlot = advLowerSlot + 15;
      const advDeadlineMs = BigInt(rawBuilder.timeAt(advLowerSlot + 90));
      const state = fields(idle);
      const nonce = state[6].int;
      const policyVersion = state[4].int;
      const oldDay = state[7].int;
      const oracleSequence = fields(oracleUtxo)[1].fields[8].int;
      const lowerMs = BigInt(rawBuilder.timeAt(advLowerSlot));
      const upperMs = BigInt(rawBuilder.timeAt(advUpperSlot));
      const day = lowerMs / 86_400_000n;
      const id = orderId(idle.input, nonce);
      const pendingOrder = {
        orderId: id,
        assetIn: offer,
        amountIn: offered,
        expectedMinOut: advMinimum,
        deadline: advDeadlineMs,
        nonce,
        oracleSequence,
        batcherFeeLovelace: advFee,
        orderDepositLovelace: deposit,
      };
      // Build MinswapOrderDatum directly (bypassing adapter.buildOrderDatum / validateOrderCanceller).
      const orderDatum = minswapOrderDatumData({
        source: idle.input,
        vaultPolicy: deployment.policyId,
        threadName: deployment.name,
        policyVersion,
        successReceiver: adapter.adapter.address,
        refundReceiver: adapter.adapter.address,
        canceller: advCanceller,
        offer,
        ask,
        order: pendingOrder,
      });
      const orderValue = adapter.buildOrderValue(offer, pendingOrder);
      const retained = valueOf(idle);
      retained.lovelace -= offered + advFee + deposit;
      const nextFields: object[] = [...state];
      nextFields[6] = { int: nonce + 1n };
      nextFields[7] = { int: day };
      nextFields[8] = { int: (day === oldDay ? state[8].int : 0n) + 1n };
      nextFields[9] = { int: (day === oldDay ? state[9].int : 0n) + offered };
      nextFields[10] = {
        constructor: 1n,
        fields: [deserializeDatum(serializeData(pendingOrderData(pendingOrder)))],
      };
      nextFields[11] = { constructor: 0n, fields: [{ int: upperMs }] };
      const redeemer = mConStr(1, [
        mConStr0([
          outRefData(idle.input),
          nonce,
          policyVersion,
          outRefData(oracleUtxo.input),
          oracleSequence,
          assetData(offer),
          assetData(ask),
          offered,
          advMinimum,
          advDeadlineMs,
          advDeadlineMs,
        ]),
      ]);
      const maliciousTx = await rawBuilder.build(
        [
          guard.pubKey({ address: agent.address }),
          validity({ invalidBefore: advLowerSlot, invalidHereafter: advUpperSlot }),
          referenceInput({ utxo: settingsUtxo, label: "settings" }),
          referenceInput({ utxo: oracleUtxo, label: "oracle" }),
          spend.plutus({
            utxo: idle,
            script: vaultScriptSource(deployment, vaultReference),
            redeemer: { data: redeemer, exUnits: { mem: 3_000_000, steps: 1_200_000_000 } },
          }),
          output({
            address: deployment.address,
            value: retained,
            datum: {
              type: "inline",
              data: { type: "JSON", content: { constructor: 0, fields: nextFields } },
            },
            label: "vault",
          }),
          output({
            address: adapter.orderAddress,
            value: orderValue,
            datum: { type: "inline", data: orderDatum },
            label: "order",
          }),
        ],
        { payer: agent.wallet },
      );
      await maliciousTx.sign();
      let rejectionMessage: string | undefined;
      try {
        await provider.submitTx(maliciousTx.signedTx!);
      } catch (err) {
        const parts: string[] = [];
        let cur: unknown = err;
        for (let depth = 0; depth < 5 && cur != null; depth++) {
          if (typeof cur === "string") {
            parts.push(cur);
            break;
          }
          if (cur instanceof Error) {
            if (cur.message) parts.push(cur.message);
            const anyCur = cur as unknown as Record<string, unknown>;
            if (anyCur.response && typeof anyCur.response === "object") {
              const resp = anyCur.response as Record<string, unknown>;
              if (resp.data !== undefined) {
                parts.push(
                  typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data),
                );
              }
            }
            cur = anyCur.cause;
          } else {
            parts.push(JSON.stringify(cur));
            break;
          }
        }
        rejectionMessage = parts.join(" | ");
      }
      expect(rejectionMessage, `${label} must be rejected on-chain by Yaci node`).toBeDefined();
      // Prove this was NOT an off-chain MeshJS builder guardrail error.
      expect(rejectionMessage).not.toMatch(
        /below oracle slippage floor|exceeds policy max_batcher_fee_lovelace|exceeds global_max_batcher_fee_lovelace|cannot be agent_pkh/i,
      );
      // Prove this WAS a real Cardano Conway Plutus V3 on-chain script evaluation rejection
      // specifically from our vault.ak validator spending the live Vault UTxO.
      expect(rejectionMessage).toContain("ConwayUtxowFailure");
      expect(rejectionMessage).toContain("ValidationTagMismatch");
      expect(rejectionMessage).toContain("PlutusFailure");
      expect(rejectionMessage).toContain("The PlutusV3 script failed");
      expect(rejectionMessage).toContain("CekError");
      expect(rejectionMessage).toContain(deployment.policyId);
      expect(rejectionMessage).toContain(idle.input.txHash);
      const compactError = rejectionMessage!
        .replace(/Base64-encoded script bytes:[\s\S]*?The script hash is:/, "Base64-encoded script bytes: <omitted> The script hash is:")
        .replace(/TxInfo:[\s\S]*/, "");
      console.log(`ADVERSARIAL_REJECTED [${label}] txHash=${maliciousTx.txHash}`);
      console.log(`ADVERSARIAL_ERROR [${label}] ${compactError}`);

      // Re-query the live Vault UTxO on Yaci immediately to prove zero state mutation.
      const liveVaultUtxos = await provider.fetchAddressUTxOs(deployment.address);
      const untouched = liveVaultUtxos.find(
        (u) =>
          u.input.txHash === idle.input.txHash && u.input.outputIndex === idle.input.outputIndex,
      );
      expect(untouched, `${label} must leave Vault UTxO untouched on-chain`).toBeDefined();
      expect(untouched!.output.amount).toEqual(idle.output.amount);
      expect(untouched!.output.plutusData).toBe(idle.output.plutusData);
      checkVault(untouched!, deployment.unit, nonce, 0n);
      console.log(
        `VAULT_PRESERVED [${label}] utxo=${untouched!.input.txHash}#${untouched!.input.outputIndex} nonce=${nonce} status=Idle lovelace=${untouched!.output.amount.find((a) => a.unit === "lovelace")?.quantity}`,
      );
    }

    // Vector A (Slippage M01): expected_min_out = 77_220_000n < 77_457_600n floor
    await submitRawAdversarial("vector-a-slippage-m01", { expectedMinOut: 77_220_000n });
    // Vector B1 (Batcher Fee Overflow): 1_000_001n > policy max (1_000_000n) & global cap (900_000n)
    await submitRawAdversarial("vector-b1-batcher-fee", { batcherFeeLovelace: 1_000_001n });
    // Vector B2 (Agent as Canceller): CancellerOwner(agent_pkh)
    await submitRawAdversarial("vector-b2-canceller-agent", {
      canceller: { kind: "owner", pubKeyHash: agent.keyHash },
    });

    for (const mode of ["settle", "owner", "keeper"]) {
      const lowerSlot = await tip();
      const deadline = lowerSlot + (mode === "keeper" ? 22 : 90);
      const deadlineMs = BigInt(builder.timeAt(deadline));
      const params = {
        builder,
        payer: agent.wallet,
        deployment,
        vaultUtxo: idle,
        vaultReference,
        settingsUtxo,
        settings,
        oracleUtxo,
        adapter,
        offer,
        ask,
        offered,
        minimum,
        deadlineMs,
        intentExpiryMs: deadlineMs,
        batcherFeeLovelace: fee,
        orderDepositLovelace: deposit,
        canceller: { kind: "adapter" as const, scriptHash: adapter.adapter.scriptHash },
        lowerSlot,
        upperSlot: lowerSlot + 15,
      };
      const submit = await buildSubmitRebalanceTx(params);
      checkOrder(submit, params);
      await send("submit-" + mode, submit);
      let pending = await read(submit, "vault");
      const order = await read(submit, "order");
      // Signature-only local order script stands in for the external batcher.
      const fill = await builder.build(
        [
          spend.native({ utxo: order, script: batcher }),
          ...(mode === "settle" ? [spend.pubKey({ utxo: await read(supply, "stock") })] : []),
          output({
            label: "adapter",
            address: adapter.adapter.address,
            datum: inline(mConStr0([])),
            value:
              mode === "settle"
                ? { lovelace: deposit, [quote]: minimum }
                : { lovelace: deposit + offered },
          }),
        ],
        { payer: maker.wallet },
      );
      await send("batch-" + mode, fill);
      const result = await read(fill, "adapter");
      if (mode === "keeper") {
        const revoke = await admin.revokeAgent(deployment, pending);
        await send("revoke", revoke);
        pending = await read(revoke, "vault");
        expect(fields(pending)[5].constructor).toBe(1n);
        await expect.poll(tip, { timeout: 45000, interval: 1000 }).toBeGreaterThan(deadline);
      }
      const now = await tip();
      if (mode === "keeper") expect(now).toBeGreaterThan(deadline);
      const exit = {
        builder,
        payer: mode === "owner" ? owner.wallet : keeper.wallet,
        deployment,
        vaultUtxo: pending,
        vaultReference,
        adapter,
        adapterUtxos: [result],
        lowerSlot: now,
        upperSlot: now + 15,
      };
      if (mode !== "keeper") expect(exit.upperSlot).toBeLessThan(deadline);
      const tx =
        mode === "settle"
          ? await buildSettleRebalanceTx({ ...exit, received: minimum })
          : await buildCancelRebalanceTx(exit);
      if (mode !== "settle")
        expect(tx.prototype.body.required_signers ?? []).toEqual(
          mode === "owner" ? [owner.keyHash] : [],
        );
      checkExit(tx, pending, result, deployment.unit);
      await send(mode, tx);
      idle = await read(tx, "vault");
      expect(fields(idle)).toEqual(fields(labeled(tx, "vault")));
      expect(idle.output.amount).toEqual(expect.arrayContaining(labeled(tx, "vault").output.amount));
      checkVault(idle, deployment.unit, fields(pending)[6].int + 1n, 0n);
      expect(await provider.fetchAddressUTxOs(adapter.adapter.address)).toHaveLength(0);
      if (mode !== "keeper")
        await expect.poll(tip, { timeout: 25000, interval: 1000 }).toBeGreaterThan(lowerSlot + 16);
    }
  },
  300_000,
);

const agentKey = "33".repeat(28);
const ownerKey = "11".repeat(28);
function payer(hash: string) {
  const address = addr(hash);
  const funds = { input: ref(hash.slice(0, 2)), output: { address, amount: amount(50_000_000n) } };
  return {
    getChangeAddress: async () => address,
    getUtxos: async () => [funds],
    getCollateral: async () => [{ ...funds, input: { ...funds.input, outputIndex: 1 } }],
  };
}
function fixture(cap?: bigint) {
  const builder = new TxBuilder({
    network: "preprod",
    params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
  });
  const settingsRef = { policyId: "aa".repeat(28), tokenName: settingsName };
  const deployment = vaultDeployment(ref("01"), settingsRef, 0);
  const updater = "22".repeat(28);
  const oracle = oracleDeployment(ref("02"), updater, 0);
  const ask = { policy: "44".repeat(28), name: "41424934" };
  const { adapter, settings, settingsDatum, policy } = config(
    deployment,
    oracle,
    updater,
    "cc".repeat(28),
    ask,
    cap,
  );
  const lowerSlot = 100_000_000;
  const time = BigInt(builder.timeAt(lowerSlot));
  const deadlineMs = time + 90_000n;
  const state = initialVaultData(ownerKey, addr(ownerKey), policy, time / 86_400_000n);
  state.fields[5] = mConStr0([mConStr0([agentKey, deadlineMs + 60_000n])]);
  function nft(
    id: string,
    address: string,
    unit: string,
    datum: ReturnType<typeof mConStr0>,
    ada = 5_000_000n,
  ) {
    return {
      input: ref(id),
      output: {
        address,
        amount: [...amount(ada), { unit, quantity: "1" }],
        plutusData: serializeData(datum),
      },
    };
  }
  expect(Buffer.from(oracle.name, "hex").toString()).toBe("MANDATE_ORACLE_V1");
  return {
    builder,
    payer: payer(agentKey),
    deployment,
    adapter,
    settings,
    offer,
    ask,
    settingsUtxo: nft("03", addr(ownerKey), settingsRef.policyId + settingsName, settingsDatum),
    oracleUtxo: nft("04", oracle.address, oracle.unit, oracleFeedData(updater, observation(ask, time))),
    vaultUtxo: nft("05", deployment.address, deployment.unit, state, 800_000_000n),
    vaultReference: {
      input: ref("06"),
      output: {
        address: addr(ownerKey),
        amount: amount(110_000_000n),
        scriptRef: resolveScriptRef(deployment.script),
      },
    },
    lowerSlot,
    upperSlot: lowerSlot + 10,
    deadlineMs,
    intentExpiryMs: deadlineMs,
    offered,
    minimum,
    batcherFeeLovelace: fee,
    orderDepositLovelace: deposit,
    canceller: { kind: "adapter" as const, scriptHash: adapter.adapter.scriptHash },
  };
}

it.each([
  ["policy", 1_500_000n, 1_000_001n, /exceeds policy max_batcher_fee_lovelace/],
  ["global", 900_000n, 900_001n, /exceeds global_max_batcher_fee_lovelace/],
] as const)("rejects %s batcher cap + 1", async (_, cap, value, error) => {
  await expect(buildSubmitRebalanceTx({ ...fixture(cap), batcherFeeLovelace: value })).rejects.toThrow(
    error,
  );
});
it("rejects agent as owner canceller", async () => {
  await expect(
    buildSubmitRebalanceTx({ ...fixture(), canceller: { kind: "owner", pubKeyHash: agentKey } }),
  ).rejects.toThrow(/agent_pkh/);
});
it.each([77_220_000n, minimum - 1n])("rejects M01 minimum %s under 77,457,600", async (low) => {
  expect((offered * 163n * 99n) / (250n * 100n)).toBe(minimum);
  await expect(buildSubmitRebalanceTx({ ...fixture(), minimum: low })).rejects.toThrow(
    /floor \(77457600\)/,
  );
});
it.each(["settle", "owner", "keeper"])(
  "chains actual Mesh submit output into %s",
  async (mode) => {
    const p = fixture(fee);
    checkVault(p.vaultUtxo, p.deployment.unit, 0n, 0n);
    const tx = await buildSubmitRebalanceTx(p);
    const { pending } = checkOrder(tx, p);
    expect(pending.output.amount).toContainEqual(amount(800_000_000n - offered - fee - deposit)[0]);
    const result = {
      input: ref("07"),
      output: {
        address: p.adapter.adapter.address,
        amount:
          mode === "settle"
            ? [...amount(deposit), { unit: p.ask.policy + p.ask.name, quantity: String(minimum) }]
            : amount(deposit + offered),
        plutusData: serializeData(mConStr0([])),
      },
    };
    const lowerSlot = p.lowerSlot + (mode === "keeper" ? 91 : 12);
    const exit = {
      ...p,
      payer: payer(mode === "owner" ? ownerKey : "77".repeat(28)),
      vaultUtxo: pending,
      adapterUtxos: [result],
      lowerSlot,
      upperSlot: lowerSlot + 10,
    };
    if (mode === "settle") {
      await expect(buildSettleRebalanceTx({ ...exit, received: minimum - 1n })).rejects.toThrow(
        /below expected_min_out/,
      );
      checkExit(
        await buildSettleRebalanceTx({ ...exit, received: minimum }),
        pending,
        result,
        p.deployment.unit,
      );
    } else {
      const cancel = await buildCancelRebalanceTx(exit);
      expect(cancel.prototype.body.required_signers ?? []).toEqual(mode === "owner" ? [ownerKey] : []);
      checkExit(cancel, pending, result, p.deployment.unit);
    }
  },
  20000,
);
