import {
  applyParamsToScript,
  type Data,
  deserializeAddress,
  deserializeDatum,
  guard,
  type IFetcher,
  type ISubmitter,
  mConStr,
  mConStr0,
  mConStr1,
  mint,
  type NetworkInput,
  output,
  referenceInput,
  resolveDataHash,
  resolveScriptHash,
  resolveScriptRef,
  serializeData,
  serializePlutusScript,
  spend,
  stringToHex,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import {
  type AssetId,
  assetData,
  assetUnit,
  type AuthorizationMethod,
  type Credential,
  credentialData,
  type ExpirySetting,
  type LiquidityAdapter,
  minswapOrderDatumData,
  type OracleFormat,
  orderId,
  outRefData,
  type PendingOrder,
  pendingOrderData,
  validateOrderCanceller,
  type VaultSettings,
} from "./minswap-adapter.js";
import { ceilQuote, parseOracleUtxoObservation } from "./oracle.js";

type Value = Record<string, bigint>;
type Constructor = { constructor: bigint; fields: object[] };

export const VAULT_ABI_VERSION = 4n;

export type VaultSettingsRef = {
  policyId: string;
  tokenName: string;
};

export type VaultPolicy = {
  oracle: {
    policy: string;
    name: string;
    script: string;
    updater: Credential;
    offer: AssetId;
    ask: AssetId;
    offerDecimals: bigint;
    askDecimals: bigint;
  };
  adapterScript: string;
  orderScript: string;
  maxOracleAgeMs: bigint;
  maxValidityMs: bigint;
  maxOrderLifetimeMs: bigint;
  maxSlippageBps: bigint;
  maxTradesPerDay: bigint;
  maxTradeLovelace: bigint;
  maxDailyLovelace: bigint;
  maxBatcherFeeLovelace: bigint;
  maxOrderDepositLovelace: bigint;
  minVaultLovelace: bigint;
  maxTradeBps: bigint;
  cooldownMs: bigint;
};

export type VaultDeployment = ReturnType<typeof vaultDeployment>;

export type SubmitRebalanceParams = {
  builder: TxBuilder;
  payer: TxWallet;
  deployment: VaultDeployment;
  vaultUtxo: UTxO;
  vaultReference?: UTxO;
  settingsUtxo: UTxO;
  settings?: VaultSettings;
  oracleUtxo: UTxO;
  oracleFormat?: OracleFormat;
  adapter: LiquidityAdapter;
  offer: AssetId;
  ask: AssetId;
  lpAsset: AssetId;
  offered: bigint;
  minimum: bigint;
  deadlineMs: bigint;
  intentExpiryMs: bigint;
  batcherFeeLovelace: bigint;
  orderDepositLovelace?: bigint;
  canceller: AuthorizationMethod;
  killable?: boolean;
  expirySetting?: ExpirySetting;
  lowerSlot: number;
  upperSlot: number;
};

export type SettleRebalanceParams = {
  builder: TxBuilder;
  payer: TxWallet;
  deployment: VaultDeployment;
  vaultUtxo: UTxO;
  vaultReference?: UTxO;
  adapter: LiquidityAdapter;
  adapterUtxos: UTxO[];
  received: bigint;
  lowerSlot: number;
  upperSlot: number;
};

export type CancelRebalanceParams = {
  builder: TxBuilder;
  payer: TxWallet;
  deployment: VaultDeployment;
  vaultUtxo: UTxO;
  vaultReference?: UTxO;
  adapter: LiquidityAdapter;
  adapterUtxos?: UTxO[];
  orderUtxo?: UTxO;
  orderScript?: { code: string; version: "V3" };
  orderRedeemer?: Data;
  requireOwnerSignature?: boolean;
  lowerSlot: number;
  upperSlot: number;
};

const version = "V3";

export function payoutData(address: string) {
  const { pubKeyHash, stakeCredentialHash, stakeScriptCredentialHash } =
    deserializeAddress(address);
  if (!pubKeyHash) throw new Error("Vault payout requires a payment key");
  const stake = stakeScriptCredentialHash
    ? credentialData({ kind: "script", hash: stakeScriptCredentialHash })
    : stakeCredentialHash
      ? credentialData({ kind: "key", hash: stakeCredentialHash })
      : undefined;
  return mConStr0([
    credentialData({ kind: "key", hash: pubKeyHash }),
    stake ? mConStr0([mConStr0([stake])]) : mConStr1([]),
  ]);
}

export function policyData(policy: VaultPolicy) {
  const oracle = policy.oracle;
  return mConStr0([
    mConStr0([
      oracle.policy, oracle.name, oracle.script, credentialData(oracle.updater),
      assetData(oracle.offer), assetData(oracle.ask), oracle.offerDecimals, oracle.askDecimals,
    ]),
    policy.adapterScript,
    policy.orderScript,
    policy.maxOracleAgeMs,
    policy.maxValidityMs,
    policy.maxOrderLifetimeMs,
    policy.maxSlippageBps,
    policy.maxTradesPerDay,
    policy.maxTradeLovelace,
    policy.maxDailyLovelace,
    policy.maxBatcherFeeLovelace,
    policy.maxOrderDepositLovelace,
    policy.minVaultLovelace,
    policy.maxTradeBps,
    policy.cooldownMs,
  ]);
}

export function initialVaultData(owner: string, payout: string, policy: VaultPolicy, day: bigint) {
  return mConStr0([
    VAULT_ABI_VERSION,
    credentialData({ kind: "key", hash: owner }),
    payoutData(payout),
    policyData(policy),
    0n,
    mConStr1([]),
    0n,
    day,
    0n,
    0n,
    mConStr0([]),
    mConStr1([]),
  ]);
}

export function vaultDeployment(
  seed: UTxO["input"],
  settings: VaultSettingsRef,
  networkId: 0 | 1,
) {
  const template = bundledBlueprint?.validators.find(({ title }) => title === "vault.vault.mint");
  if (!template) throw new Error("Build the Vault CIP-57 blueprint before constructing transactions");
  const seedData = mConStr0([seed.txHash, BigInt(seed.outputIndex)]);
  const name = resolveDataHash(mConStr0([stringToHex("MANDATE_THREAD_V1"), seedData]));
  const code = applyParamsToScript(template.compiledCode, [
    seedData,
    settings.policyId,
    settings.tokenName,
  ]);
  const script = { code, version } as const;
  const policyId = resolveScriptHash(code, version);
  const { address } = serializePlutusScript(script, undefined, networkId);
  return { script, policyId, name, unit: policyId + name, address, settings };
}

export function vaultScriptSource(deployment: VaultDeployment, reference?: UTxO) {
  if (!reference) return deployment.script;
  // Validate the carried script, rather than relying on an indexer's hash field.
  if (reference.output.scriptRef !== resolveScriptRef(deployment.script)) {
    throw new Error("Reference output does not carry the matching Vault script");
  }
  return { reference, scriptHash: deployment.policyId, version: deployment.script.version };
}

type VaultJson = { constructor: bigint; fields: object[] };

export function vaultState(deployment: VaultDeployment, utxo: UTxO) {
  if (
    utxo.output.address !== deployment.address ||
    !utxo.output.plutusData ||
    !utxo.output.amount.some(({ unit, quantity }) => unit === deployment.unit && quantity === "1")
  ) {
    throw new Error("Expected an inline-datum UTxO carrying the deployment's Thread NFT");
  }
  const state = deserializeDatum<VaultJson>(utxo.output.plutusData);
  const nonce = state.fields?.[6];
  const datumVersion = state.fields?.[0];
  if (
    !datumVersion ||
    !("int" in datumVersion) ||
    datumVersion.int !== VAULT_ABI_VERSION ||
    state.constructor !== 0n ||
    state.fields?.length !== 12 ||
    !nonce ||
    typeof nonce !== "object" ||
    !("int" in nonce)
  ) {
    throw new Error("Invalid VaultDatum v4");
  }
  return { fields: state.fields, nonce: BigInt(nonce.int as bigint) };
}

export function valueOf(utxo: UTxO): Value {
  return Object.fromEntries(utxo.output.amount.map(({ unit, quantity }) => [unit, BigInt(quantity)]));
}

function asFields(data: object): object[] {
  if (!("fields" in data) || !Array.isArray(data.fields)) {
    throw new Error("Expected constructor data");
  }
  return data.fields as object[];
}

function asInt(data: object): bigint {
  if (!("int" in data) || typeof data.int !== "bigint") {
    throw new Error("Expected integer data");
  }
  return data.int;
}

function asBytes(data: object): string {
  if (!("bytes" in data) || typeof data.bytes !== "string") {
    throw new Error("Expected byte data");
  }
  return data.bytes;
}

function asAsset(data: object): AssetId {
  const [policy, name] = asFields(data);
  return { policy: asBytes(policy), name: asBytes(name) };
}

function addAsset(value: Record<string, bigint>, unit: string, delta: bigint) {
  const next = (value[unit] ?? 0n) + delta;
  if (next < 0n) throw new Error(`Insufficient vault balance for ${unit}`);
  if (next === 0n) delete value[unit];
  else value[unit] = next;
}

function toJsonDatum(data: object): Constructor {
  return deserializeDatum<Constructor>(serializeData(data));
}

function extractOwnerPkh(ownerField: object): string {
  const ownerCred = ownerField as Constructor;
  if (ownerCred.constructor !== 0n || !ownerCred.fields?.length) {
    throw new Error("VaultDatum owner must be a VerificationKey credential");
  }
  return asBytes(ownerCred.fields[0]);
}

function extractAgentPkh(agentField: object): string | undefined {
  const opt = agentField as Constructor;
  if (opt.constructor === 1n) return undefined;
  if (opt.constructor === 0n && opt.fields?.length) {
    const agentKey = opt.fields[0] as Constructor;
    if (agentKey.fields?.length) return asBytes(agentKey.fields[0]);
  }
  return undefined;
}

function extractPendingOrder(statusField: object): PendingOrder {
  const status = statusField as Constructor;
  if (status.constructor !== 1n || status.fields?.length !== 1) {
    throw new Error("VaultDatum must be in PendingRebalance status");
  }
  const f = asFields(status.fields[0]);
  if (f.length !== 9) throw new Error("Invalid PendingOrder v4 datum");
  return {
    orderId: asBytes(f[0]),
    assetIn: asAsset(f[1]),
    amountIn: asInt(f[2]),
    expectedMinOut: asInt(f[3]),
    deadline: asInt(f[4]),
    nonce: asInt(f[5]),
    oracleSequence: asInt(f[6]),
    batcherFeeLovelace: asInt(f[7]),
    orderDepositLovelace: asInt(f[8]),
  };
}

export async function buildSubmitRebalanceTx(params: SubmitRebalanceParams) {
  const {
    builder, payer, deployment, vaultUtxo, vaultReference,
    settingsUtxo, settings, oracleUtxo, oracleFormat, adapter,
    offer, ask, lpAsset, offered, minimum, deadlineMs, intentExpiryMs,
    batcherFeeLovelace, canceller, killable, expirySetting, lowerSlot, upperSlot,
  } = params;
  const orderDepositLovelace = params.orderDepositLovelace ?? 0n;

  if (offered <= 0n) throw new Error("offered amount must be positive");
  if (batcherFeeLovelace <= 0n) {
    throw new Error("batcher_fee_lovelace must be strictly positive");
  }
  if (orderDepositLovelace < 0n) {
    throw new Error("order_deposit_lovelace must be non-negative");
  }

  const { fields: state, nonce } = vaultState(deployment, vaultUtxo);
  const policyFields = asFields(state[3]);
  const oraclePolicyFields = asFields(policyFields[0]);
  const policyOfferDecimals = asInt(oraclePolicyFields[6]);
  const policyAskDecimals = asInt(oraclePolicyFields[7]);
  const policyAdapterScript = asBytes(policyFields[1]);
  const policyOrderScript = asBytes(policyFields[2]);
  const maxSlippageBps = asInt(policyFields[6]);
  const maxBatcherFeeLovelace = asInt(policyFields[10]);
  const maxOrderDepositLovelace = asInt(policyFields[11]);
  const minVaultLovelace = asInt(policyFields[12]);

  if (batcherFeeLovelace > maxBatcherFeeLovelace) {
    throw new Error(
      `batcher_fee_lovelace (${batcherFeeLovelace}) exceeds policy max_batcher_fee_lovelace (${maxBatcherFeeLovelace})`,
    );
  }
  if (orderDepositLovelace > maxOrderDepositLovelace) {
    throw new Error(
      `order_deposit_lovelace (${orderDepositLovelace}) exceeds policy max_order_deposit_lovelace (${maxOrderDepositLovelace})`,
    );
  }
  if (settings) {
    if (settings.pauseProtocol) {
      throw new Error("Protocol is paused in Settings");
    }
    if (batcherFeeLovelace > settings.globalMaxBatcherFeeLovelace) {
      throw new Error(
        `batcher_fee_lovelace (${batcherFeeLovelace}) exceeds global_max_batcher_fee_lovelace (${settings.globalMaxBatcherFeeLovelace})`,
      );
    }
    if (!settings.authorizedOrderScripts.includes(policyOrderScript)) {
      throw new Error("Policy order_script is not in Settings authorized_order_scripts");
    }
    if (!settings.authorizedAdapterScripts.includes(policyAdapterScript)) {
      throw new Error("Policy adapter_script is not in Settings authorized_adapter_scripts");
    }
  }

  const ownerPkh = extractOwnerPkh(state[1]);
  const agentPkh = extractAgentPkh(state[5]);
  validateOrderCanceller(canceller, ownerPkh, adapter.adapter.scriptHash, agentPkh);

  const obs = parseOracleUtxoObservation(
    oracleUtxo,
    { offer, ask, offerDecimals: policyOfferDecimals, askDecimals: policyAskDecimals },
    oracleFormat,
  );
  const { offerDecimals, askDecimals, numerator, denominator, sequence: oracleSequence } = obs;

  const minAllowedOut = ceilQuote(offered, obs, maxSlippageBps);
  if (minimum < minAllowedOut) {
    throw new Error(
      `expected_min_out (${minimum}) is below oracle slippage floor (${minAllowedOut})`,
    );
  }

  const policyVersion = asInt(state[4]);
  const id = orderId(vaultUtxo.input, nonce);
  const lower = BigInt(builder.timeAt(lowerSlot));
  const upper = BigInt(builder.timeAt(upperSlot));
  const day = lower / 86_400_000n;
  const oldDay = asInt(state[7]);

  const offeredUnit = assetUnit(offer);
  let charge = offered;
  if (offeredUnit !== "lovelace") {
    const n = offered * numerator * 10n ** askDecimals;
    const d = denominator * 10n ** offerDecimals;
    charge = (n + d - 1n) / d;
  }

  const pendingOrder: PendingOrder = {
    orderId: id,
    assetIn: offer,
    amountIn: offered,
    expectedMinOut: minimum,
    deadline: deadlineMs,
    nonce,
    oracleSequence,
    batcherFeeLovelace,
    orderDepositLovelace,
  };

  const orderDatum = adapter.buildOrderDatum({
    ownerPkh,
    agentPkh,
    canceller,
    offer,
    ask,
    lpAsset,
    order: pendingOrder,
    killable,
    expirySetting,
  });

  const orderValue = adapter.buildOrderValue(offer, pendingOrder);

  const retained = valueOf(vaultUtxo);
  addAsset(retained, offeredUnit, -offered);
  addAsset(retained, "lovelace", -(batcherFeeLovelace + orderDepositLovelace));
  if ((retained.lovelace ?? 0n) < minVaultLovelace) {
    throw new Error(
      `Vault continuation lovelace (${retained.lovelace ?? 0n}) below min_vault_lovelace (${minVaultLovelace})`,
    );
  }

  const nextFields = [...state];
  nextFields[6] = { int: nonce + 1n };
  nextFields[7] = { int: day };
  nextFields[8] = { int: (day === oldDay ? asInt(state[8]) : 0n) + 1n };
  nextFields[9] = { int: (day === oldDay ? asInt(state[9]) : 0n) + charge };
  nextFields[10] = { constructor: 1n, fields: [toJsonDatum(pendingOrderData(pendingOrder))] };
  nextFields[11] = { constructor: 0n, fields: [{ int: upper }] };

  const redeemer = mConStr(1, [
    mConStr0([
      outRefData(vaultUtxo.input),
      nonce,
      policyVersion,
      outRefData(oracleUtxo.input),
      oracleSequence,
      assetData(offer),
      assetData(ask),
      offered,
      minimum,
      deadlineMs,
      intentExpiryMs,
    ]),
  ]);

  return builder.build(
    [
      guard.pubKey({ address: await payer.getChangeAddress() }),
      validity({ invalidBefore: lowerSlot, invalidHereafter: upperSlot }),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      referenceInput({ utxo: oracleUtxo, label: "oracle" }),
      spend.plutus({
        utxo: vaultUtxo,
        script: vaultScriptSource(deployment, vaultReference),
        redeemer: { data: redeemer },
      }),
      output({
        address: deployment.address,
        value: retained,
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields: nextFields } } },
        label: "vault",
      }),
      output({
        address: adapter.orderAddress,
        value: orderValue,
        datum: { type: "inline", data: minswapOrderDatumData(orderDatum) },
        label: "order",
      }),
    ],
    { payer },
  );
}

export async function buildSettleRebalanceTx(params: SettleRebalanceParams) {
  const {
    builder, payer, deployment, vaultUtxo, vaultReference,
    adapter, adapterUtxos, received, lowerSlot, upperSlot,
  } = params;

  if (adapterUtxos.length === 0) {
    throw new Error("SettleRebalance requires at least one MinswapV2Adapter UTxO");
  }

  const { fields: state, nonce } = vaultState(deployment, vaultUtxo);
  const order = extractPendingOrder(state[10]);
  if (received < order.expectedMinOut) {
    throw new Error(
      `Received amount (${received}) is below expected_min_out (${order.expectedMinOut})`,
    );
  }

  const policyFields = asFields(state[3]);
  const oracleFields = asFields(policyFields[0]);
  const ask = asAsset(oracleFields[5]);
  const askUnit = assetUnit(ask);

  const totalAdapterLovelace = adapterUtxos.reduce(
    (acc, u) => acc + (valueOf(u).lovelace ?? 0n),
    0n,
  );

  const value = valueOf(vaultUtxo);
  if (askUnit === "lovelace") {
    const minReturned = order.orderDepositLovelace + received;
    const returnedLovelace =
      totalAdapterLovelace > minReturned ? totalAdapterLovelace : minReturned;
    addAsset(value, "lovelace", returnedLovelace);
  } else {
    const totalAdapterAsk = adapterUtxos.reduce(
      (acc, u) => acc + (valueOf(u)[askUnit] ?? 0n),
      0n,
    );
    if (received < totalAdapterAsk) {
      throw new Error(
        `Received ask (${received}) must be at least total adapter ask (${totalAdapterAsk})`,
      );
    }
    const returnedLovelace =
      totalAdapterLovelace > order.orderDepositLovelace
        ? totalAdapterLovelace
        : order.orderDepositLovelace;
    addAsset(value, "lovelace", returnedLovelace);
    addAsset(value, askUnit, received);
  }

  const nextFields = [...state];
  nextFields[6] = { int: nonce + 1n };
  nextFields[10] = { constructor: 0n, fields: [] };

  return builder.build(
    [
      validity({ invalidBefore: lowerSlot, invalidHereafter: upperSlot }),
      spend.plutus({
        utxo: vaultUtxo,
        script: vaultScriptSource(deployment, vaultReference),
        redeemer: { data: mConStr(2, []) },
      }),
      ...adapterUtxos.map((utxo) =>
        spend.plutus({
          utxo,
          script: adapter.adapter.script,
          redeemer: { data: adapter.settleRedeemer() },
        }),
      ),
      output({
        address: deployment.address,
        value,
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields: nextFields } } },
        label: "vault",
      }),
    ],
    { payer },
  );
}

export async function buildCancelRebalanceTx(params: CancelRebalanceParams) {
  const {
    builder, payer, deployment, vaultUtxo, vaultReference,
    adapter, adapterUtxos, orderUtxo, orderScript, orderRedeemer,
    lowerSlot, upperSlot,
  } = params;

  const hasAdapter = Boolean(adapterUtxos && adapterUtxos.length > 0);
  const hasOrder = Boolean(orderUtxo);
  if (hasAdapter === hasOrder) {
    throw new Error("CancelRebalance requires either adapterUtxos or orderUtxo (not both)");
  }

  const { fields: state, nonce } = vaultState(deployment, vaultUtxo);
  const order = extractPendingOrder(state[10]);
  const lowerMs = BigInt(builder.timeAt(lowerSlot));
  const ownerPkh = extractOwnerPkh(state[1]);
  const needsOwnerSig = params.requireOwnerSignature ?? lowerMs < order.deadline;

  const totalAdapterLovelace = hasAdapter
    ? adapterUtxos!.reduce((acc, u) => acc + (valueOf(u).lovelace ?? 0n), 0n)
    : 0n;

  const value = valueOf(vaultUtxo);
  const inUnit = assetUnit(order.assetIn);
  if (inUnit === "lovelace") {
    const minReturned = order.orderDepositLovelace + order.amountIn;
    const returnedLovelace =
      totalAdapterLovelace > minReturned ? totalAdapterLovelace : minReturned;
    addAsset(value, "lovelace", returnedLovelace);
  } else {
    const returnedLovelace =
      totalAdapterLovelace > order.orderDepositLovelace
        ? totalAdapterLovelace
        : order.orderDepositLovelace;
    addAsset(value, "lovelace", returnedLovelace);
    addAsset(value, inUnit, order.amountIn);
  }

  const nextFields = [...state];
  nextFields[6] = { int: nonce + 1n };
  nextFields[10] = { constructor: 0n, fields: [] };

  const parts = [
    ...(needsOwnerSig ? [guard.pubKey({ keyHash: ownerPkh })] : []),
    validity({ invalidBefore: lowerSlot, invalidHereafter: upperSlot }),
    spend.plutus({
      utxo: vaultUtxo,
      script: vaultScriptSource(deployment, vaultReference),
      redeemer: { data: mConStr(3, []) },
    }),
    ...(hasAdapter
      ? adapterUtxos!.map((utxo) =>
          spend.plutus({
            utxo,
            script: adapter.adapter.script,
            redeemer: { data: adapter.cancelRedeemer() },
          }),
        )
      : [
          spend.plutus({
            utxo: orderUtxo!,
            script: orderScript ?? adapter.adapter.script,
            redeemer: { data: orderRedeemer ?? mConStr1([]) },
          }),
        ]),
    output({
      address: deployment.address,
      value,
      datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields: nextFields } } },
      label: "vault",
    }),
  ];

  return builder.build(parts, { payer });
}

export class VaultBuilders {
  private readonly builder: TxBuilder;

  constructor(
    network: NetworkInput, provider: IFetcher & ISubmitter, private readonly payer: TxWallet,
    private readonly reference?: UTxO,
  ) {
    this.builder = new TxBuilder({ network, provider });
  }

  async create(
    deployment: VaultDeployment,
    seed: UTxO,
    payout: string,
    policy: VaultPolicy,
    funding: Value,
    lowerSlot: number,
    upperSlot: number,
  ) {
    const owner = deserializeAddress(await this.payer.getChangeAddress()).pubKeyHash;
    if (!owner) throw new Error("Vault owner requires a payment key");
    const day = BigInt(this.builder.timeAt(lowerSlot)) / 86_400_000n;
    return this.builder.build([
      spend.pubKey({ utxo: seed }),
      guard.pubKey({ keyHash: owner }),
      validity({ invalidBefore: lowerSlot, invalidHereafter: upperSlot }),
      mint.plutus({
        script: vaultScriptSource(deployment, this.reference),
        redeemer: { data: mConStr0([]) },
        assets: { [deployment.name]: 1n },
      }),
      output({
        address: deployment.address,
        value: { ...funding, [deployment.unit]: 1n },
        datum: { type: "inline", data: initialVaultData(owner, payout, policy, day) },
        label: "vault",
      }),
    ], { payer: this.payer });
  }

  async deposit(deployment: VaultDeployment, utxo: UTxO, contribution: Value) {
    const { fields, nonce } = vaultState(deployment, utxo);
    const entries = Object.entries(contribution);
    if (!entries.length || entries.some(([unit, amount]) => unit === deployment.unit || amount <= 0n)) {
      throw new Error("Deposit must add positive amounts and cannot add a Thread NFT");
    }
    const value = valueOf(utxo);
    for (const [unit, amount] of entries) value[unit] = (value[unit] ?? 0n) + amount;
    fields[6] = { int: nonce + 1n };
    return this.builder.build([
      spend.plutus({ utxo, script: vaultScriptSource(deployment, this.reference), redeemer: { data: mConStr0([]) } }),
      output({
        address: deployment.address,
        value,
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields } } },
        label: "vault",
      }),
    ], { payer: this.payer });
  }

  async close(deployment: VaultDeployment, utxo: UTxO, payout: string) {
    const { fields } = vaultState(deployment, utxo);
    if (serializeData(fields[2], "JSON") !== serializeData(payoutData(payout))) {
      throw new Error("Close must pay the immutable VaultDatum payout");
    }
    const value = valueOf(utxo);
    delete value[deployment.unit];
    return this.builder.build([
      guard.pubKey({ address: await this.payer.getChangeAddress() }),
      spend.plutus({ utxo, script: vaultScriptSource(deployment, this.reference), redeemer: { data: mConStr(7, []) } }),
      mint.plutus({
        script: vaultScriptSource(deployment, this.reference),
        redeemer: { data: mConStr1([]) },
        assets: { [deployment.name]: -1n },
      }),
      output({ address: payout, value, label: "payout" }),
    ], { payer: this.payer });
  }
}
