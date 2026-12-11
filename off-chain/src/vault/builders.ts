import {
  applyParamsToScript,
  mConStr,
  deserializeAddress,
  deserializeDatum,
  guard,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  mConStr1,
  type NetworkInput,
  output,
  mint,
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

type AssetId = { policy: string; name: string };
type Credential = { kind: "key" | "script"; hash: string };
type Value = Record<string, bigint>;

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
  orderMarkerPolicy: string;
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

const version = "V3";

const credentialData = ({ kind, hash }: Credential) =>
  kind === "key" ? mConStr0([hash]) : mConStr1([hash]);

const assetData = ({ policy, name }: AssetId) => mConStr0([policy, name]);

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
    policy.orderMarkerPolicy,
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
    3n, credentialData({ kind: "key", hash: owner }), payoutData(payout),
    policyData(policy), 0n, mConStr1([]), 0n, day, 0n, 0n, mConStr0([]), mConStr1([]),
  ]);
}

export function vaultDeployment(seed: UTxO["input"], networkId: 0 | 1) {
  const template = bundledBlueprint?.validators.find(({ title }) => title === "vault.vault.mint");
  if (!template) throw new Error("Build the Vault CIP-57 blueprint before constructing transactions");
  const seedData = mConStr0([seed.txHash, BigInt(seed.outputIndex)]);
  const name = resolveDataHash(mConStr0([stringToHex("MANDATE_THREAD_V1"), seedData]));
  const code = applyParamsToScript(template.compiledCode, [seedData]);
  const script = { code, version } as const;
  const policyId = resolveScriptHash(code, version);
  const { address } = serializePlutusScript(script, undefined, networkId);
  return { script, policyId, name, unit: policyId + name, address };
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
  if (!datumVersion || !("int" in datumVersion) || datumVersion.int !== 3n || state.constructor !== 0n || state.fields?.length !== 12 || !nonce || typeof nonce !== "object" || !("int" in nonce)) {
    throw new Error("Invalid VaultDatum v3");
  }
  return { fields: state.fields, nonce: BigInt(nonce.int as bigint) };
}

export function valueOf(utxo: UTxO): Value {
  return Object.fromEntries(utxo.output.amount.map(({ unit, quantity }) => [unit, BigInt(quantity)]));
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
