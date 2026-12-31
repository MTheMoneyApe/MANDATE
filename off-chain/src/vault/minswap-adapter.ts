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

export type OracleFormat = "MandateFeedV1" | "Charli3FeedV1";

export type OracleRegistryEntry = {
  policy: string;
  name: string;
  script: string;
  updater: Credential;
  format: OracleFormat;
};

export type VaultSettings = {
  pauseProtocol: boolean;
  globalMaxBatcherFeeLovelace: bigint;
  authorizedOracles: OracleRegistryEntry[];
  authorizedOrderScripts: string[];
  authorizedAdapterScripts: string[];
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

/** Minswap V2 OrderAuthorizationMethod (Constr 0..3). */
export type AuthorizationMethod =
  | { kind: "signature"; pubKeyHash: string }
  | { kind: "spendScript"; scriptHash: string }
  | { kind: "withdrawScript"; scriptHash: string }
  | { kind: "mintScript"; scriptHash: string };

/** Alias for `AuthorizationMethod` used as order canceller. */
export type OrderCanceller = AuthorizationMethod;

/** Minswap V2 ExtraOrderDatum (Constr 0..2). */
export type ExtraDatum =
  | { kind: "none" }
  | { kind: "datumHash"; hash: string }
  | { kind: "inlineDatumHash"; hash: string };

/** Minswap V2 SwapAmountOption (Constr 0..1). */
export type SwapAmount =
  | { kind: "specificAmount"; amount: bigint }
  | { kind: "all"; threshold: bigint };

/** Minswap V2 OrderStep::SwapExactIn (Constr 0). */
export type OrderStep = {
  kind: "swapExactIn";
  aToBDirection: boolean;
  swapAmount: SwapAmount;
  minimumReceive: bigint;
  killable: boolean;
};

/** Optional Minswap V2 expiry setting: `(expiredTimeMs, maxTipLovelace)`. */
export type ExpirySetting = {
  expiredTime: bigint;
  maxTip: bigint;
};

/** Real Minswap V2 OrderV2 (OrderDatum) matching `minswap/minswap-dex-v2` (Constr 0, 9 fields). */
export type MinswapOrderDatum = {
  canceller: AuthorizationMethod;
  refundReceiver: string;
  refundReceiverDatum: ExtraDatum;
  successReceiver: string;
  successReceiverDatum: ExtraDatum;
  lpAsset: AssetId;
  step: OrderStep;
  maxBatcherFee: bigint;
  expirySetting?: ExpirySetting;
};

export type MinswapV2AdapterDeployment = ReturnType<typeof minswapV2AdapterDeployment>;
export type VaultSettingsDeployment = ReturnType<typeof vaultSettingsDeployment>;

export interface LiquidityAdapter {
  readonly mode: "ASYNCHRONOUS";
  readonly adapter: MinswapV2AdapterDeployment;
  readonly orderScript: string;
  readonly orderAddress: string;
  buildOrderDatum(params: {
    ownerPkh: string;
    agentPkh?: string;
    canceller: AuthorizationMethod;
    offer: AssetId;
    ask: AssetId;
    lpAsset: AssetId;
    order: PendingOrder;
    killable?: boolean;
    expirySetting?: ExpirySetting;
    refundReceiver?: string;
    successReceiver?: string;
    refundReceiverDatum?: ExtraDatum;
    successReceiverDatum?: ExtraDatum;
  }): MinswapOrderDatum;
  buildOrderValue(offer: AssetId, order: PendingOrder): Record<string, bigint>;
  settleRedeemer(): ReturnType<typeof mConStr0>;
  cancelRedeemer(): ReturnType<typeof mConStr1>;
}

const version = "V3" as const;

export const MANDATE_SETTINGS_TOKEN_NAME = stringToHex("MANDATE_SETTINGS_V1");

function boolData(value: boolean) {
  return value ? mConStr1([]) : mConStr0([]);
}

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

/**
 * Construct a Plutus V3 script address from its 28-byte script hash and optional staking credential.
 * CIP-19 header bytes:
 * - No stake (enterprise script): 0x70 (testnet) / 0x71 (mainnet)
 * - Key stake (base script+key):  0x10 (testnet) / 0x11 (mainnet)
 * - Script stake (base script+script): 0x30 (testnet) / 0x31 (mainnet)
 */
export function scriptAddress(
  scriptHash: string,
  networkId: 0 | 1,
  stakeCredential?: Credential,
): string {
  let headerByte: number;
  if (!stakeCredential) {
    headerByte = 0x70 | networkId;
  } else if (stakeCredential.kind === "key") {
    headerByte = 0x10 | networkId;
  } else {
    headerByte = 0x30 | networkId;
  }
  const header = headerByte.toString(16).padStart(2, "0");
  const payload = Buffer.from(
    header + scriptHash + (stakeCredential ? stakeCredential.hash : ""),
    "hex",
  );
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

export function oracleFormatData(format: OracleFormat) {
  return format === "MandateFeedV1" ? mConStr0([]) : mConStr1([]);
}

export function oracleRegistryEntryData(entry: OracleRegistryEntry) {
  return mConStr0([
    entry.policy,
    entry.name,
    entry.script,
    credentialData(entry.updater),
    oracleFormatData(entry.format),
  ]);
}

export function vaultSettingsData(settings: VaultSettings) {
  if (settings.globalMaxBatcherFeeLovelace < 0n) {
    throw new Error("globalMaxBatcherFeeLovelace must be non-negative");
  }
  return mConStr0([
    boolData(settings.pauseProtocol),
    settings.globalMaxBatcherFeeLovelace,
    settings.authorizedOracles.map(oracleRegistryEntryData),
    settings.authorizedOrderScripts,
    settings.authorizedAdapterScripts,
  ]);
}

/** Wraps `VaultSettings` inside `contracts_library/settings/types.SettingsDatum`. */
export function vaultSettingsDatumData(settings: VaultSettings) {
  return mConStr0([vaultSettingsData(settings), mConStr1([]), mConStr1([])]);
}

export function vaultSettingsDeployment(
  seed: UTxO["input"],
  adminPkh: string,
  networkId: 0 | 1,
) {
  const template = bundledBlueprint?.validators.find(
    ({ title }) => title === "vault_settings.vault_settings.mint",
  );
  if (!template) {
    throw new Error("Build the VaultSettings CIP-57 blueprint before constructing transactions");
  }
  const code = applyParamsToScript(template.compiledCode, [outRefData(seed), adminPkh]);
  const script = { code, version } as const;
  const policyId = resolveScriptHash(code, version);
  const name = MANDATE_SETTINGS_TOKEN_NAME;
  const { address } = serializePlutusScript(script, undefined, networkId);
  return { script, policyId, name, unit: policyId + name, address };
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

export function authorizationMethodData(method: AuthorizationMethod) {
  switch (method.kind) {
    case "signature":
      return mConStr0([method.pubKeyHash]);
    case "spendScript":
      return mConStr1([method.scriptHash]);
    case "withdrawScript":
      return mConStr2([method.scriptHash]);
    case "mintScript":
      return mConStr(3, [method.scriptHash]);
  }
}

export const orderCancellerData = authorizationMethodData;

export function extraDatumData(datum: ExtraDatum) {
  switch (datum.kind) {
    case "none":
      return mConStr0([]);
    case "datumHash":
      return mConStr1([datum.hash]);
    case "inlineDatumHash":
      return mConStr2([datum.hash]);
  }
}

export function swapAmountData(amount: SwapAmount) {
  switch (amount.kind) {
    case "specificAmount":
      return mConStr0([amount.amount]);
    case "all":
      return mConStr1([amount.threshold]);
  }
}

export function orderStepData(step: OrderStep) {
  return mConStr0([
    boolData(step.aToBDirection),
    swapAmountData(step.swapAmount),
    step.minimumReceive,
    boolData(step.killable),
  ]);
}

export function validateOrderCanceller(
  canceller: AuthorizationMethod,
  ownerPkh: string,
  adapterScript: string,
  agentPkh?: string,
): void {
  if (canceller.kind === "withdrawScript" || canceller.kind === "mintScript") {
    throw new Error(
      "Order canceller must be Signature(owner_pkh) or SpendScript(adapter_script)",
    );
  }
  if (canceller.kind === "signature") {
    if (agentPkh && canceller.pubKeyHash === agentPkh) {
      throw new Error("Order canceller cannot be agent_pkh");
    }
    if (canceller.pubKeyHash !== ownerPkh) {
      throw new Error("Signature canceller must match VaultDatum owner_pkh");
    }
    return;
  }
  if (canceller.scriptHash !== adapterScript) {
    throw new Error("SpendScript canceller must match VaultPolicy adapter_script");
  }
}

export function minswapOrderDatumData(datum: MinswapOrderDatum) {
  return mConStr0([
    authorizationMethodData(datum.canceller),
    addressData(datum.refundReceiver),
    extraDatumData(datum.refundReceiverDatum),
    addressData(datum.successReceiver),
    extraDatumData(datum.successReceiverDatum),
    assetData(datum.lpAsset),
    orderStepData(datum.step),
    datum.maxBatcherFee,
    datum.expirySetting
      ? mConStr0([[datum.expirySetting.expiredTime, datum.expirySetting.maxTip]])
      : mConStr1([]),
  ]);
}

export function minswapV2AdapterDeployment(
  vaultPolicy: string,
  threadName: string,
  networkId: 0 | 1,
  stakeCredential?: Credential,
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
  const address = stakeCredential
    ? scriptAddress(scriptHash, networkId, stakeCredential)
    : serializePlutusScript(script, undefined, networkId).address;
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
    options?: {
      orderStakeCredential?: Credential;
      adapterStakeCredential?: Credential;
    },
  ) {
    this.adapter = minswapV2AdapterDeployment(
      vaultPolicy,
      threadName,
      networkId,
      options?.adapterStakeCredential,
    );
    this.orderScript = orderScript;
    this.orderAddress = scriptAddress(orderScript, networkId, options?.orderStakeCredential);
  }

  buildOrderDatum(params: {
    ownerPkh: string;
    agentPkh?: string;
    canceller: AuthorizationMethod;
    offer: AssetId;
    ask: AssetId;
    lpAsset: AssetId;
    order: PendingOrder;
    killable?: boolean;
    expirySetting?: ExpirySetting;
    refundReceiver?: string;
    successReceiver?: string;
    refundReceiverDatum?: ExtraDatum;
    successReceiverDatum?: ExtraDatum;
  }): MinswapOrderDatum {
    validateOrderCanceller(
      params.canceller,
      params.ownerPkh,
      this.adapter.scriptHash,
      params.agentPkh,
    );
    if (params.expirySetting) {
      if (params.expirySetting.expiredTime !== params.order.deadline) {
        throw new Error("OrderV2 expirySetting.expiredTime must match order.deadline");
      }
      if (
        params.expirySetting.maxTip < 0n ||
        params.expirySetting.maxTip > params.order.batcherFeeLovelace
      ) {
        throw new Error(
          "OrderV2 expirySetting.maxTip must be in [0, batcherFeeLovelace]",
        );
      }
    }
    const isAdaOffer = params.offer.policy === "" && params.offer.name === "";
    return {
      canceller: params.canceller,
      refundReceiver: params.refundReceiver ?? this.adapter.address,
      refundReceiverDatum: params.refundReceiverDatum ?? { kind: "none" },
      successReceiver: params.successReceiver ?? this.adapter.address,
      successReceiverDatum: params.successReceiverDatum ?? { kind: "none" },
      lpAsset: params.lpAsset,
      step: {
        kind: "swapExactIn",
        aToBDirection: isAdaOffer,
        swapAmount: { kind: "specificAmount", amount: params.order.amountIn },
        minimumReceive: params.order.expectedMinOut,
        killable: params.killable ?? false,
      },
      maxBatcherFee: params.order.batcherFeeLovelace,
      expirySetting: params.expirySetting,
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
