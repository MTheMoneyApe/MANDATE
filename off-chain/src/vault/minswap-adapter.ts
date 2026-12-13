import {
  applyParamsToScript,
  deserializeAddress,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  resolveDataHash,
  resolveScriptHash,
  serializePlutusScript,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";

export type AssetId = { policy: string; name: string };
export type Credential = { kind: "key" | "script"; hash: string };

export type OracleRegistryEntry = {
  policy: string;
  name: string;
  script: string;
  updater: Credential;
};

export type VaultSettings = {
  pauseProtocol: boolean;
  globalMaxBatcherFeeLovelace: bigint;
  authorizedOracles: OracleRegistryEntry[];
};

export type PendingOrder = {
  orderId: string;
  assetIn: AssetId;
  amountIn: bigint;
  expectedMinOut: bigint;
  deadline: bigint;
  nonce: bigint;
  oracleSequence: bigint;
  batcherFeeLovelace: bigint;
  orderDepositLovelace: bigint;
};

export type OrderCanceller =
  | { kind: "owner"; pubKeyHash: string }
  | { kind: "adapter"; scriptHash: string }
  | { kind: "other"; credential: Credential };

export type MinswapOrderDatum = {
  source: UTxO["input"];
  vaultPolicy: string;
  threadName: string;
  policyVersion: bigint;
  successReceiver: string;
  refundReceiver: string;
  canceller: OrderCanceller;
  offer: AssetId;
  ask: AssetId;
  order: PendingOrder;
};

export type MinswapV2AdapterDeployment = ReturnType<typeof minswapV2AdapterDeployment>;

export interface LiquidityAdapter {
  readonly mode: "ASYNCHRONOUS";
  readonly adapter: MinswapV2AdapterDeployment;
  readonly orderScript: string;
  readonly orderAddress: string;
  buildOrderDatum(params: {
    source: UTxO["input"];
    vaultPolicy: string;
    threadName: string;
    policyVersion: bigint;
    ownerPkh: string;
    agentPkh?: string;
    canceller: OrderCanceller;
    offer: AssetId;
    ask: AssetId;
    order: PendingOrder;
  }): MinswapOrderDatum;
  buildOrderValue(offer: AssetId, order: PendingOrder): Record<string, bigint>;
  settleRedeemer(): ReturnType<typeof mConStr0>;
  cancelRedeemer(): ReturnType<typeof mConStr1>;
}

const version = "V3" as const;

export function credentialData({ kind, hash }: Credential) {
  return kind === "key" ? mConStr0([hash]) : mConStr1([hash]);
}

export function assetData({ policy, name }: AssetId) {
  return mConStr0([policy, name]);
}

export function outRefData(ref: UTxO["input"]) {
  return mConStr0([ref.txHash, BigInt(ref.outputIndex)]);
}

export function addressData(address: string) {
  const { pubKeyHash, scriptHash, stakeCredentialHash, stakeScriptCredentialHash } =
    deserializeAddress(address);
  const payment = scriptHash
    ? credentialData({ kind: "script", hash: scriptHash })
    : pubKeyHash
      ? credentialData({ kind: "key", hash: pubKeyHash })
      : undefined;
  if (!payment) throw new Error("Address requires a payment credential");
  const stake = stakeScriptCredentialHash
    ? credentialData({ kind: "script", hash: stakeScriptCredentialHash })
    : stakeCredentialHash
      ? credentialData({ kind: "key", hash: stakeCredentialHash })
      : undefined;
  return mConStr0([payment, stake ? mConStr0([mConStr0([stake])]) : mConStr1([])]);
}

export function scriptAddress(scriptHash: string, networkId: 0 | 1): string {
  // Construct a Plutus V3 script address from its 28-byte script hash.
  // Header byte: 0x70 for testnet (networkId 0), 0x71 for mainnet (networkId 1).
  const header = networkId === 1 ? "71" : "70";
  const payload = Buffer.from(header + scriptHash, "hex");
  return bech32Encode(networkId === 1 ? "addr" : "addr_test", payload);
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >>> i) & 1) chk ^= gen[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >>> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function bech32Encode(hrp: string, data: Uint8Array): string {
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const byte of data) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >>> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const values = [...bech32HrpExpand(hrp), ...words, 0, 0, 0, 0, 0, 0];
  const polymod = bech32Polymod(values) ^ 1;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i++) checksum.push((polymod >>> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...checksum].map((w) => BECH32_CHARSET[w]).join("")}`;
}

export function orderId(source: UTxO["input"], nonce: bigint): string {
  return resolveDataHash(mConStr0([stringToHex("MANDATE_ORDER_V1"), outRefData(source), nonce]));
}

export function oracleRegistryEntryData(entry: OracleRegistryEntry) {
  return mConStr0([entry.policy, entry.name, entry.script, credentialData(entry.updater)]);
}

export function vaultSettingsData(settings: VaultSettings) {
  if (settings.globalMaxBatcherFeeLovelace < 0n) {
    throw new Error("globalMaxBatcherFeeLovelace must be non-negative");
  }
  return mConStr0([
    settings.pauseProtocol ? mConStr1([]) : mConStr0([]),
    settings.globalMaxBatcherFeeLovelace,
    settings.authorizedOracles.map(oracleRegistryEntryData),
  ]);
}

export function pendingOrderData(order: PendingOrder) {
  return mConStr0([
    order.orderId,
    assetData(order.assetIn),
    order.amountIn,
    order.expectedMinOut,
    order.deadline,
    order.nonce,
    order.oracleSequence,
    order.batcherFeeLovelace,
    order.orderDepositLovelace,
  ]);
}

export function orderCancellerData(canceller: OrderCanceller) {
  switch (canceller.kind) {
    case "owner":
      return mConStr0([canceller.pubKeyHash]);
    case "adapter":
      return mConStr1([canceller.scriptHash]);
    case "other":
      return mConStr2([credentialData(canceller.credential)]);
  }
}

export function validateOrderCanceller(
  canceller: OrderCanceller,
  ownerPkh: string,
  adapterScript: string,
  agentPkh?: string,
): void {
  if (canceller.kind === "other") {
    throw new Error("Order canceller must be CancellerOwner(owner_pkh) or CancellerAdapter(adapter_script)");
  }
  if (canceller.kind === "owner") {
    if (agentPkh && canceller.pubKeyHash === agentPkh) {
      throw new Error("Order canceller cannot be agent_pkh");
    }
    if (canceller.pubKeyHash !== ownerPkh) {
      throw new Error("CancellerOwner must match VaultDatum owner_pkh");
    }
    return;
  }
  if (canceller.scriptHash !== adapterScript) {
    throw new Error("CancellerAdapter must match VaultPolicy adapter_script");
  }
}

export function minswapOrderDatumData(datum: MinswapOrderDatum) {
  return mConStr0([
    outRefData(datum.source),
    datum.vaultPolicy,
    datum.threadName,
    datum.policyVersion,
    addressData(datum.successReceiver),
    addressData(datum.refundReceiver),
    orderCancellerData(datum.canceller),
    assetData(datum.offer),
    assetData(datum.ask),
    pendingOrderData(datum.order),
  ]);
}

export function minswapV2AdapterDeployment(
  vaultPolicy: string,
  threadName: string,
  networkId: 0 | 1,
) {
  const template = bundledBlueprint?.validators.find(
    ({ title }) => title === "minswap_v2_adapter.minswap_v2_adapter.spend",
  );
  if (!template) {
    throw new Error("Build the Minswap V2 Adapter CIP-57 blueprint before constructing transactions");
  }
  const code = applyParamsToScript(template.compiledCode, [vaultPolicy, threadName]);
  const script = { code, version } as const;
  const scriptHash = resolveScriptHash(code, version);
  const { address } = serializePlutusScript(script, undefined, networkId);
  return { script, scriptHash, policyId: scriptHash, address };
}

export function assetUnit({ policy, name }: AssetId): string {
  return policy ? policy + name : "lovelace";
}

export class MinswapV2Adapter implements LiquidityAdapter {
  readonly mode = "ASYNCHRONOUS" as const;
  readonly adapter: MinswapV2AdapterDeployment;
  readonly orderScript: string;
  readonly orderAddress: string;

  constructor(
    vaultPolicy: string,
    threadName: string,
    orderScript: string,
    networkId: 0 | 1,
  ) {
    this.adapter = minswapV2AdapterDeployment(vaultPolicy, threadName, networkId);
    this.orderScript = orderScript;
    this.orderAddress = scriptAddress(orderScript, networkId);
  }

  buildOrderDatum(params: {
    source: UTxO["input"];
    vaultPolicy: string;
    threadName: string;
    policyVersion: bigint;
    ownerPkh: string;
    agentPkh?: string;
    canceller: OrderCanceller;
    offer: AssetId;
    ask: AssetId;
    order: PendingOrder;
  }): MinswapOrderDatum {
    validateOrderCanceller(
      params.canceller,
      params.ownerPkh,
      this.adapter.scriptHash,
      params.agentPkh,
    );
    return {
      source: params.source,
      vaultPolicy: params.vaultPolicy,
      threadName: params.threadName,
      policyVersion: params.policyVersion,
      successReceiver: this.adapter.address,
      refundReceiver: this.adapter.address,
      canceller: params.canceller,
      offer: params.offer,
      ask: params.ask,
      order: params.order,
    };
  }

  buildOrderValue(offer: AssetId, order: PendingOrder): Record<string, bigint> {
    const value: Record<string, bigint> = {
      lovelace: order.batcherFeeLovelace + order.orderDepositLovelace,
    };
    const offerUnit = assetUnit(offer);
    value[offerUnit] = (value[offerUnit] ?? 0n) + order.amountIn;
    return value;
  }

  settleRedeemer() {
    return mConStr0([]);
  }

  cancelRedeemer() {
    return mConStr1([]);
  }
}

export { mConStr };
