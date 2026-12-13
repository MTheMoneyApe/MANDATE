import {
  collateral, collateralReturn, guard, mConStr0, mint, output, resolveScriptRef, spend, toMeshUtxo,
  TxBuilder, validity, type BuiltTx, type IEvaluator, type UTxO,
} from "@meshsdk/core";
import { deserializeTx } from "@meshsdk/core-cst";
import { paymentKey, refKey } from "./remote-preprod-provider.js";

type Script = { code: string; version: "V3" };
export type Deployment = { address: string; policyId: string; name: string; unit: string; script: Script };
const lovelace = (utxo: UTxO) => BigInt(utxo.output.amount.find(({ unit }) => unit === "lovelace")?.quantity ?? "0");

export function metrics(tx: BuiltTx, builder: TxBuilder, funding: UTxO, collateralUtxo?: UTxO) {
  const payer = funding.output.address;
  const bytes = tx.tx.length / 2;
  const params = builder.params!;
  const decoded = deserializeTx(tx.tx);
  const witness = decoded.witnessSet();
  if (witness.vkeys()?.values().length || witness.bootstraps()?.values().length ||
      bytes + 128 > params.maxTxSize ||
      tx.signers.keyHashes.join() !== paymentKey(payer) || tx.signers.byronAddresses.length ||
      tx.inputs.length !== 1 || refKey(tx.inputs[0]) !== refKey(funding.input) ||
      tx.referenceInputs.length || tx.change.some((row) => row.address !== payer)) {
    throw new Error("Unexpected witness, input, change or transaction size");
  }

  const minimum = (bytes: number) => BigInt(bytes + 160) * BigInt(params.coinsPerUtxoSize);
  const outputs = decoded.body().outputs();
  const minimums = outputs.map((out, index) => {
    const min = minimum(out.toCbor().length / 2);
    if (out.amount().coin() < min) throw new Error(`Output ${index} is below live min-ADA`);
    return min.toString();
  });
  const expectedCollateral = (tx.fee * BigInt(params.collateralPercent) + 99n) / 100n;
  const returned = decoded.body().collateralReturn();
  if (returned && (returned.amount().coin() < minimum(returned.toCbor().length / 2) ||
      tx.collateral?.return?.address !== payer)) throw new Error("Invalid collateral return");

  if (collateralUtxo) {
    if (tx.collateral?.inputs.length !== 1 || refKey(tx.collateral.inputs[0]) !== refKey(collateralUtxo.input) ||
        tx.collateral.total < expectedCollateral || lovelace(collateralUtxo) < tx.collateral.total ||
        tx.redeemers.length !== 1 || tx.exUnits.mem <= 0n || tx.exUnits.steps <= 0n ||
        tx.exUnits.mem > BigInt(params.maxTxExMem) || tx.exUnits.steps > BigInt(params.maxTxExSteps)) {
      throw new Error("Unexpected collateral inputs or execution budget");
    }
  } else if (tx.collateral || tx.redeemers.length) throw new Error("Unexpected Plutus evaluation for reference publication");

  if (tx.outputs.reduce((sum, item) => sum + lovelace(toMeshUtxo(item)), tx.fee) !== lovelace(funding)) {
    throw new Error("Lovelace cannot be reconciled with reserved funding");
  }
  return {
    txId: tx.txHash, unsignedBytes: bytes, signedSizeUpperEstimate: bytes + 128,
    maxTxSize: params.maxTxSize, feeLovelace: tx.fee.toString(), outputMinLovelace: minimums,
    collateralRequiredLovelace: collateralUtxo ? expectedCollateral.toString() : null,
    collateralReservedLovelace: collateralUtxo ? lovelace(collateralUtxo).toString() : null,
    totalCollateralLovelace: tx.collateral?.total.toString() ?? null,
    memory: tx.exUnits.mem.toString(), steps: tx.exUnits.steps.toString(),
    maxMemory: params.maxTxExMem, maxSteps: params.maxTxExSteps,
  };
}

export async function buildReferencePublication(
  builder: TxBuilder, funding: UTxO, address: string, script: Script, from: number, until: number,
) {
  const tx = await builder.build([
    spend.pubKey({ utxo: funding }),
    validity({ invalidBefore: from, invalidHereafter: until }),
    output({ address, value: {}, scriptRef: script, label: "reference" }),
  ], { payer: { changeAddress: funding.output.address, utxos: [] } });
  const result = toMeshUtxo(tx.outputs[0]);
  if (result.output.address !== address || result.output.scriptRef !== resolveScriptRef(script) ||
      tx.outputs.length !== tx.change.length + 1) throw new Error("Unexpected reference output");
  return { cbor: tx.tx, ...metrics(tx, builder, funding) };
}

export async function mintInitial(
  builder: TxBuilder, evaluator: IEvaluator, funding: UTxO, guarantee: UTxO,
  deployment: Deployment, amount: bigint, inline: string, from: number, until: number,
) {
  const payer = funding.output.address;
  if (lovelace(funding) <= amount || guarantee.output.address !== payer || refKey(guarantee.input) === refKey(funding.input)) {
    throw new Error("Seed does not cover capital or mint collateral is invalid");
  }
  const tx = await builder.build([
    spend.pubKey({ utxo: funding }),
    collateral({ utxo: guarantee }),
    collateralReturn({ address: payer }),
    guard.pubKey({ keyHash: paymentKey(payer) }),
    validity({ invalidBefore: from, invalidHereafter: until }),
    mint.plutus({ script: deployment.script, redeemer: { data: mConStr0([]) }, assets: { [deployment.name]: 1n } }),
    output({
      address: deployment.address, value: { lovelace: amount, [deployment.unit]: 1n },
      datum: { type: "inline", data: { type: "CBOR", content: inline } }, label: "mint",
    }),
  ], { payer: { changeAddress: payer, utxos: [] }, topUpCollateral: false });

  const result = toMeshUtxo(tx.outputs[0]);
  if (result.output.address !== deployment.address || result.output.plutusData !== inline ||
      lovelace(result) !== amount || result.output.amount.length !== 2 ||
      !result.output.amount.some(({ unit, quantity }) => unit === deployment.unit && quantity === "1") ||
      tx.outputs.length !== tx.change.length + 1) throw new Error("Unexpected NFT output or inline datum");

  const measured = metrics(tx, builder, funding, guarantee);
  const [final] = await evaluator.evaluateTx(tx.tx);
  if (!final || final.tag !== "MINT" || final.index !== 0 ||
      BigInt(final.budget.mem) > tx.exUnits.mem || BigInt(final.budget.steps) > tx.exUnits.steps) {
    throw new Error("Final remote evaluation exceeds the budget encoded in the unsigned body");
  }
  return { cbor: tx.tx, ...measured, finalEvaluation: final.budget };
}
