import {
  applyCborEncoding, deserializeDatum, guard, type IFetcher, type ISubmitter,
  mConStr, mConStr0, mint, type NetworkInput, output, referenceInput, resolveDataHash,
  resolveScriptHash, serializePlutusScript, spend, stringToHex, TxBuilder,
  toMeshUtxo, type TxWallet, type UTxO, validity,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import { type VaultDeployment, valueOf, vaultState } from "./builders.js";
import { simulatedFill, type SimulatedPool } from "./simulated-dex.js";

type Constructor = { constructor: bigint; fields: object[] };
type Asset = { policy: string; name: string };
type Window = { lowerSlot: number; upperSlot: number };
type Submit = Window & {
  oracle: UTxO;
  offer: Asset;
  ask: Asset;
  offered: bigint;
  minimum: bigint;
  deadlineMs: bigint;
  intentExpiryMs: bigint;
  depositLovelace?: bigint;
};

const outRef = (ref: UTxO["input"]) => mConStr0([ref.txHash, BigInt(ref.outputIndex)]);
const assetData = ({ policy, name }: Asset) => mConStr0([policy, name]);
const unit = ({ policy, name }: Asset) => policy ? policy + name : "lovelace";

export function escrowDeployment(networkId: 0 | 1) {
  const template = bundledBlueprint?.validators.find(({ title }) =>
    title === "test_escrow.test_escrow.mint",
  );
  if (!template) throw new Error("Build the test escrow CIP-57 blueprint first");
  const script = { code: applyCborEncoding(template.compiledCode), version: "V3" } as const;
  const policyId = resolveScriptHash(script.code, script.version);
  return { script, policyId, address: serializePlutusScript(script, undefined, networkId).address };
}

export function markerName(source: UTxO["input"], nonce: bigint) {
  return resolveDataHash(mConStr0([stringToHex("MANDATE_ORDER_V1"), outRef(source), nonce]));
}

function read(utxo: UTxO) {
  if (!utxo.output.plutusData) throw new Error("Order and feed require inline data");
  return deserializeDatum<Constructor>(utxo.output.plutusData).fields;
}

function fields(data: object) {
  if (!("fields" in data) || !Array.isArray(data.fields)) throw new Error("Expected constructor data");
  return data.fields as object[];
}

function integer(data: object): bigint {
  if (!("int" in data) || typeof data.int !== "bigint") throw new Error("Expected integer data");
  return data.int;
}

function bytes(data: object): string {
  if (!("bytes" in data) || typeof data.bytes !== "string") throw new Error("Expected byte data");
  return data.bytes;
}

function asset(data: object): Asset {
  const [policy, name] = fields(data);
  return { policy: bytes(policy), name: bytes(name) };
}

function json(data: object) {
  return { type: "JSON" as const, content: data };
}

function constr(index: bigint, entries: object[]): Constructor {
  return { constructor: index, fields: entries };
}

function add(value: Record<string, bigint>, assetUnit: string, delta: bigint) {
  const next = (value[assetUnit] ?? 0n) + delta;
  if (next < 0n) throw new Error("Insufficient vault capital");
  if (next === 0n) delete value[assetUnit];
  else value[assetUnit] = next;
}

export class VaultLifecycleBuilders {
  private readonly builder: TxBuilder;

  constructor(
    network: NetworkInput, private readonly provider: IFetcher & ISubmitter, private readonly payer: TxWallet,
    private readonly adapter: ReturnType<typeof escrowDeployment>,
    private readonly vaultReference: UTxO,
  ) {
    this.builder = new TxBuilder({ network, provider });
  }

  async submit(vault: VaultDeployment, input: UTxO, intent: Submit) {
    const { fields: state, nonce } = vaultState(vault, input);
    const price = fields(read(intent.oracle)[1]);
    const offeredUnit = unit(intent.offer);
    const sequence = integer(price[8]);
    const policyVersion = integer(state[4]);
    const orderName = markerName(input.input, nonce);
    const deposit = intent.depositLovelace ?? 0n;
    const lower = BigInt(this.builder.timeAt(intent.lowerSlot));
    const upper = BigInt(this.builder.timeAt(intent.upperSlot));
    const day = lower / 86_400_000n;
    const oldDay = integer(state[7]);
    let charge = intent.offered;
    if (offeredUnit !== "lovelace") {
      const n = intent.offered * integer(price[5]) * 10n ** integer(price[4]);
      const d = integer(price[6]) * 10n ** integer(price[3]);
      charge = (n + d - 1n) / d;
    }
    const order = constr(0n, [
      { bytes: orderName }, { int: nonce }, { int: intent.offered }, { int: intent.minimum },
      { int: sequence }, { int: intent.deadlineMs }, { int: 0n }, { int: deposit },
    ]);
    const locked = constr(0n, [
      constr(0n, [{ bytes: input.input.txHash }, { int: BigInt(input.input.outputIndex) }]),
      { bytes: vault.policyId }, { bytes: vault.name }, { int: policyVersion },
      constr(0n, [constr(1n, [{ bytes: vault.policyId }]), constr(1n, [])]),
      state[1],
      constr(0n, [{ bytes: intent.offer.policy }, { bytes: intent.offer.name }]),
      constr(0n, [{ bytes: intent.ask.policy }, { bytes: intent.ask.name }]),
      order,
    ]);
    state[6] = { int: nonce + 1n };
    state[7] = { int: day };
    state[8] = { int: (day === oldDay ? integer(state[8]) : 0n) + 1n };
    state[9] = { int: (day === oldDay ? integer(state[9]) : 0n) + charge };
    state[10] = constr(1n, [order]);
    state[11] = constr(0n, [{ int: upper }]);
    const retained = valueOf(input);
    add(retained, offeredUnit, -intent.offered);
    const escrowValue = { [this.adapter.policyId + orderName]: 1n };
    add(escrowValue, "lovelace", deposit);
    add(escrowValue, offeredUnit, intent.offered);
    const redeemer = mConStr(1, [mConStr0([
      outRef(input.input), nonce, policyVersion, outRef(intent.oracle.input), sequence,
      assetData(intent.offer), assetData(intent.ask), intent.offered, intent.minimum,
      intent.deadlineMs, intent.intentExpiryMs,
    ])]);
    return this.builder.build([
      guard.pubKey({ address: await this.payer.getChangeAddress() }),
      validity({ invalidBefore: intent.lowerSlot, invalidHereafter: intent.upperSlot }),
      referenceInput({ utxo: intent.oracle }),
      spend.plutus({ utxo: input, script: { reference: this.vaultReference }, redeemer: { data: redeemer } }),
      mint.plutus({ script: this.adapter.script, redeemer: { data: mConStr0([]) }, assets: { [orderName]: 1n } }),
      output({ address: vault.address, value: retained, datum: { type: "inline", data: json(constr(0n, state)) } }),
      output({ address: this.adapter.address, value: escrowValue, datum: { type: "inline", data: json(locked) } }),
    ], { payer: this.payer });
  }

  settle(vault: VaultDeployment, current: UTxO, order: UTxO, window: Window, received: bigint) {
    return this.resolve(vault, current, order, window, received);
  }

  settleSimulated(
    vault: VaultDeployment, current: UTxO, order: UTxO, window: Window, pool: SimulatedPool,
  ) {
    return this.resolve(vault, current, order, window, pool);
  }

  cancel(vault: VaultDeployment, current: UTxO, order: UTxO, window: Window) {
    return this.resolve(vault, current, order, window);
  }

  private async resolve(
    vault: VaultDeployment, current: UTxO, locked: UTxO, window: Window, fill?: bigint | SimulatedPool,
  ) {
    const cancel = fill === undefined;
    const { fields: state, nonce } = vaultState(vault, current);
    const escrow = read(locked);
    const order = fields(escrow[8]);
    const marker = bytes(order[0]);
    const simulated = typeof fill === "object" ? await simulatedFill(
      this.provider, await this.payer.getChangeAddress(), fill,
      unit(asset(escrow[6])), unit(asset(escrow[7])),
      integer(order[2]), integer(order[3]),
    ) : undefined;
    const received = typeof fill === "bigint" ? fill : simulated?.received;
    const value = valueOf(current);
    add(value, "lovelace", integer(order[7]));
    add(value, unit(asset(escrow[cancel ? 6 : 7])), received ?? integer(order[2]));
    state[6] = { int: nonce + 1n };
    state[10] = constr(0n, []);
    const burn = { data: mConStr(1, []) };
    const authorization = cancel
      ? [guard.pubKey({ address: await this.payer.getChangeAddress() })] : [];
    const tx = await this.builder.build([
      ...authorization,
      ...(simulated ? [
        spend.pubKey({ utxo: simulated.reserves }),
        output({ address: simulated.maker, value: simulated.value, label: "simulated-reserves" }),
      ] : []),
      validity({ invalidBefore: window.lowerSlot, invalidHereafter: window.upperSlot }),
      spend.plutus({
        utxo: current, script: { reference: this.vaultReference },
        redeemer: { data: mConStr(cancel ? 3 : 2, []) },
      }),
      spend.plutus({ utxo: locked, script: this.adapter.script, redeemer: burn }),
      mint.plutus({ script: this.adapter.script, redeemer: burn, assets: { [marker]: -1n } }),
      output({ address: vault.address, value, datum: { type: "inline", data: json(constr(0n, state)) } }),
    ], { payer: this.payer });
    if (simulated) {
      const continuation = tx.outputs.find(({ label }) => label === "simulated-reserves");
      const amounts = continuation && valueOf(toMeshUtxo(continuation));
      if (!amounts || Object.keys(amounts).length !== Object.keys(simulated.value).length ||
          Object.entries(simulated.value).some(([asset, quantity]) => amounts[asset] !== quantity)) {
        throw new Error("SIMULATED DEX continuation must preserve exact reserves");
      }
    }
    return tx;
  }
}
