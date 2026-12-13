import { deserializeAddress, mConStr0, resolveDataHash, stringToHex } from "@meshsdk/core";
import type { Protocol, UTxO } from "@meshsdk/core";
import { blake2b, CborReader, CborWriter, deserializeTx, HexBlob } from "@meshsdk/core-cst";
import { paymentKey, refKey } from "./remote-preprod-provider.js";
import type { Step } from "./remote-preprod-diagnostics.js";

export class FeeDeficit extends Error {}

export type Limits = Pick<Protocol, "minFeeA" | "minFeeB" | "priceMem" | "priceStep" |
  "coinsPerUtxoSize" | "collateralPercent" | "maxTxSize" | "maxTxExMem" | "maxTxExSteps">;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unsupported or inconsistent Preprod transaction");
}

function positive(value: unknown) {
  check((typeof value === "number" && Number.isSafeInteger(value) || typeof value === "string")
    && /^[1-9]\d{0,16}$/.test(String(value)));
  return BigInt(value);
}

// Parse the decimal representation, including exponent notation. No float multiplication.
function price(value: number) {
  check(typeof value === "number" && Number.isFinite(value) && value > 0);
  const match = /^(\d+)(?:\.(\d+))?(?:e-(\d+))?$/.exec(String(value));
  check(match);
  const fraction = match[2] ?? "";
  return [BigInt(match[1] + fraction), 10n ** BigInt(fraction.length + Number(match[3] ?? 0))];
}

export function minimumFee(p: Pick<Limits, "minFeeA" | "minFeeB" | "priceMem" | "priceStep">,
  bytes: number, mem: bigint, steps: bigint) {
  check(mem >= 0n && steps >= 0n);
  const [m, md] = price(p.priceMem);
  const [s, sd] = price(p.priceStep);
  const denominator = md * sd;
  return positive(p.minFeeB) + positive(p.minFeeA) * positive(bytes)
    + (mem * m * sd + steps * s * md + denominator - 1n) / denominator;
}

function fields(raw: Uint8Array, keys: number[]) {
  const reader = new CborReader(HexBlob.fromBytes(raw));
  check(reader.readStartMap() === keys.length);
  const entries = new Map<number, Uint8Array>();
  for (const expected of keys) {
    check(reader.readUInt() === BigInt(expected));
    entries.set(expected, reader.readEncodedValue());
  }
  reader.readEndMap();
  check(!reader.getBytesRemaining());
  return entries;
}

function envelope(hex: string) {
  const reader = new CborReader(HexBlob(hex));
  check(reader.readStartArray() === 4);
  const body = reader.readEncodedValue();
  const witnesses = reader.readEncodedValue();
  check(reader.readBoolean());
  const auxiliary = reader.readEncodedValue();
  reader.readEndArray();
  check(!reader.getBytesRemaining() && HexBlob.fromBytes(auxiliary) === "f6");
  return { body, witnesses, auxiliary };
}

// Only the five M11 forms: definite maps, tagged Conway sets, no auxiliary data.
function measure(hex: string, mint: boolean, count: number) {
  const { body, witnesses, auxiliary } = envelope(hex);
  fields(body, mint ? [0,1,2,3,8,9,11,13,14,16,17] : [0,1,2,3,8]);
  const entries = fields(witnesses, mint ? [5,7] : []);
  const writer = new CborWriter().writeStartArray(4).writeEncodedValue(body)
    .writeStartMap(entries.size + 1).writeInt(0).writeTag(258).writeStartArray(count);
  for (let i = 0; i < count; i++) {
    writer.writeStartArray(2).writeByteString(new Uint8Array(32).fill(i + 1))
      .writeByteString(new Uint8Array(64));
  }
  for (const [key, value] of entries) writer.writeInt(key).writeEncodedValue(value);
  const copy = writer.writeBoolean(true).writeEncodedValue(auxiliary).encodeAsHex();
  const parsed = deserializeTx(copy);
  const copied = fields(envelope(copy).witnesses, [0, ...entries.keys()]);
  for (const [key, bytes] of entries) {
    check(HexBlob.fromBytes(copied.get(key)!) === HexBlob.fromBytes(bytes));
  }
  const original = HexBlob.fromBytes(body);
  const txId = blake2b.hash(original, 32);
  check(HexBlob.fromBytes(envelope(copy).body) === original && parsed.body().hash() === txId
    && parsed.witnessSet().vkeys()?.size() === count);
  const serializedBytes = copy.length / 2;
  return { txId, serializedBytes, witnessBytes: serializedBytes - hex.length / 2, witnessCount: count };
}

function pure(utxo: UTxO) {
  const o = utxo.output;
  check(o.amount.length === 1 && o.amount[0].unit === "lovelace" && !o.scriptRef &&
    !o.scriptHash && !o.plutusData && !o.dataHash);
  return positive(o.amount[0].quantity);
}

export function verifyEnvelope(hex: string, p: Limits, funding: UTxO, collateral?: UTxO,
  mark?: (step: Step) => void) {
  mark?.("SERIALIZATION");
  const unsignedBytes = hex.length / 2;
  check(Number.isInteger(unsignedBytes) && /^[a-f0-9]+$/.test(hex)
    && BigInt(unsignedBytes + 128) <= positive(p.maxTxSize));
  const tx = deserializeTx(hex);
  const b = tx.body();
  const w = tx.witnessSet();
  const payer = funding.output.address;
  const keys = new Set([paymentKey(payer)]);
  const inputs = b.inputs().values();
  check(b.hasTaggedSets() && inputs.length === 1 &&
    refKey(funding.input) === `${inputs[0].transactionId()}#${inputs[0].index()}`);
  const required = b.requiredSigners()?.values() ?? [];
  check(required.length === (collateral ? 1 : 0));
  for (const signer of required) keys.add(signer.value());
  if (collateral) keys.add(paymentKey(collateral.output.address));
  check(keys.size === 1);
  const measured = measure(hex, !!collateral, keys.size);
  check(tx.toCbor() === hex && b.hash() === measured.txId && measured.serializedBytes <= p.maxTxSize);
  const outputs = b.outputs();
  check(outputs.length >= 1 && outputs.length <= 2);
  const first = outputs[0];
  const redeemers = w.redeemers()?.values() ?? [];
  let memory = 0n, steps = 0n;
  if (collateral) {
    const scripts = w.plutusV3Scripts()?.values();
    const minted = b.mint();
    check(scripts?.length === 1 && minted?.size === 1 && first.datum()?.asInlineData() && !first.scriptRef());
    check(deserializeAddress(first.address().toBech32()).scriptHash === scripts[0].hash());
    const [unit, amount] = [...minted][0];
    const seed = mConStr0([funding.input.txHash, BigInt(funding.input.outputIndex)]);
    const thread = resolveDataHash(mConStr0([stringToHex("MANDATE_THREAD_V1"), seed]));
    check([thread, stringToHex("MANDATE_ORACLE_V1")].includes(unit.slice(56)) && unit.startsWith(scripts[0].hash()) && amount === 1n &&
      first.amount().multiasset()?.size === 1 && first.amount().multiasset()?.get(unit) === 1n);
    check(redeemers.length === 1 && redeemers[0].tag() === 1 && redeemers[0].index() === 0n);
    memory = redeemers[0].exUnits().mem();
    steps = redeemers[0].exUnits().steps();
    check(memory > 0n && memory <= positive(p.maxTxExMem) && steps > 0n && steps <= positive(p.maxTxExSteps));
  } else {
    check(!redeemers.length && first.scriptRef()?.asPlutusV3() && !first.datum() && !first.amount().multiasset()?.size);
  }
  mark?.("MINIMUM_FEE");
  const fee = b.fee();
  const minimum = minimumFee(p, measured.serializedBytes, memory, steps);
  if (fee < minimum) {
    mark?.("FEE_DEFICIT");
    throw new FeeDeficit("Insufficient encoded fee");
  }
  mark?.("RECONCILE");
  const minAda = (out: typeof first) => {
    const min = BigInt(160 + out.toCbor().length / 2) * positive(p.coinsPerUtxoSize);
    check(out.address().getNetworkId() === 0 && out.amount().coin() >= min);
    return String(min);
  };
  const change = (out: typeof first) => check(out.address().toBech32() === payer &&
    !out.scriptRef() && !out.datum() && !out.amount().multiasset()?.size);
  if (outputs[1]) change(outputs[1]);
  check(outputs.reduce((sum, out) => sum + out.amount().coin(), fee) === pure(funding));
  const needed = (fee * positive(p.collateralPercent) + 99n) / 100n;
  if (collateral) {
    const ins = b.collateral()?.values();
    const returned = b.collateralReturn();
    const total = b.totalCollateral();
    check(ins?.length === 1 && refKey(collateral.input) !== refKey(funding.input) &&
      refKey(collateral.input) === `${ins[0].transactionId()}#${ins[0].index()}` &&
      collateral.output.address === payer && returned && total !== undefined && total >= needed &&
      total + returned.amount().coin() === pure(collateral));
    minAda(returned);
    change(returned);
  }
  return {
    ...measured, unsignedBytes, signedSizeUpperEstimate: unsignedBytes + 128, maxTxSize: p.maxTxSize,
    feeLovelace: String(fee), minimumFeeLovelace: String(minimum), surplusLovelace: String(fee - minimum),
    memory: String(memory), steps: String(steps), maxMemory: p.maxTxExMem, maxSteps: p.maxTxExSteps,
    outputMinLovelace: outputs.map(minAda),
    collateralRequiredLovelace: collateral ? String(needed) : null,
    collateralReservedLovelace: collateral ? String(pure(collateral)) : null,
    totalCollateralLovelace: collateral ? String(b.totalCollateral()) : null,
  };
}
