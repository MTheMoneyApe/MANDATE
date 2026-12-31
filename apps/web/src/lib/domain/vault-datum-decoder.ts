/**
 * ABI v4 VaultDatum CBOR / Blockfrost JSON Decoder & Live Preprod VaultRecord Builder.
 *
 * Mirrors `on-chain/lib/vault/model.ak` (ABI v4) 1:1 using `@meshsdk/core-cst`.
 * Strictly fail-closed: rejects malformed CBOR, trailing bytes, unexpected constructors,
 * or non-v4 datums.
 */

import {
  Address,
  BaseAddress,
  CredentialType,
  EnterpriseAddress,
  Hash28ByteBase16,
  HexBlob,
  NetworkId,
  Serialization,
} from "@meshsdk/core-cst";
import {
  EXPECTED_VAULT_ABI_VERSION,
  type AgentCredential,
  type AssetId,
  type Credential,
  type OracleDatum,
  type OracleReference,
  type PendingOrder,
  type VaultDatum,
  type VaultPolicy,
  type VaultStatus,
} from "@/lib/types/m01";
import type { AssetHolding, AssetMetadata, VaultRecord } from "@/lib/types/ui";

type JsonPlutusData =
  | { constructor: number; fields: JsonPlutusData[] }
  | { int: number | string }
  | { bytes: string }
  | { list: JsonPlutusData[] };

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToAsciiTicker(hex: string): string {
  if (!hex) return "TOKEN";
  try {
    const clean = hex.toLowerCase();
    // Strip CIP-68 4-byte prefix if present (e.g. 0014df10 for fungible token)
    const body = clean.startsWith("0014df10") ? clean.slice(8) : clean;
    if (body.length === 0 || body.length % 2 !== 0) return hex.slice(0, 8).toUpperCase();
    let ascii = "";
    for (let i = 0; i < body.length; i += 2) {
      const code = parseInt(body.slice(i, i + 2), 16);
      if (code < 32 || code > 126) return hex.slice(0, 8).toUpperCase();
      ascii += String.fromCharCode(code);
    }
    return ascii.trim() || hex.slice(0, 8).toUpperCase();
  } catch {
    return hex.slice(0, 8).toUpperCase();
  }
}

function plutusDataToJson(pd: Serialization.PlutusData): JsonPlutusData {
  const kind = pd.getKind();
  if (kind === Serialization.PlutusDataKind.ConstrPlutusData) {
    const constr = pd.asConstrPlutusData()!;
    const list = constr.getData();
    const fields: JsonPlutusData[] = [];
    for (let i = 0; i < list.getLength(); i++) {
      fields.push(plutusDataToJson(list.get(i)));
    }
    return {
      constructor: Number(constr.getAlternative()),
      fields,
    };
  }
  if (kind === Serialization.PlutusDataKind.Integer) {
    return { int: pd.asInteger()!.toString() };
  }
  if (kind === Serialization.PlutusDataKind.Bytes) {
    return { bytes: bytesToHex(pd.asBoundedBytes()!) };
  }
  if (kind === Serialization.PlutusDataKind.List) {
    const list = pd.asList()!;
    const items: JsonPlutusData[] = [];
    for (let i = 0; i < list.getLength(); i++) {
      items.push(plutusDataToJson(list.get(i)));
    }
    return { list: items };
  }
  throw new Error(`Unsupported PlutusData kind: ${String(kind)}`);
}

function expectConstr(
  node: unknown,
  label: string,
  expectedConstructor?: number
): { constructor: number; fields: unknown[] } {
  if (
    !node ||
    typeof node !== "object" ||
    typeof (node as { constructor?: unknown }).constructor !== "number" ||
    !Array.isArray((node as { fields?: unknown }).fields)
  ) {
    throw new Error(`${label}: expected Plutus Constr`);
  }
  const c = node as { constructor: number; fields: unknown[] };
  if (expectedConstructor !== undefined && c.constructor !== expectedConstructor) {
    throw new Error(
      `${label}: expected constructor ${expectedConstructor}, got ${c.constructor}`
    );
  }
  return c;
}

function expectBigInt(node: unknown, label: string): bigint {
  if (
    !node ||
    typeof node !== "object" ||
    !("int" in node)
  ) {
    throw new Error(`${label}: expected Plutus Int`);
  }
  const raw = (node as { int: unknown }).int;
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return BigInt(raw);
  }
  if (typeof raw === "string" && /^-?\d+$/.test(raw)) {
    return BigInt(raw);
  }
  throw new Error(`${label}: invalid Plutus Int`);
}

function expectSafeInt(node: unknown, label: string): number {
  const bi = expectBigInt(node, label);
  const num = Number(bi);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`${label}: integer out of safe JS range`);
  }
  return num;
}

function expectBytes(node: unknown, label: string): string {
  if (
    !node ||
    typeof node !== "object" ||
    typeof (node as { bytes?: unknown }).bytes !== "string"
  ) {
    throw new Error(`${label}: expected Plutus Bytes`);
  }
  const hex = (node as { bytes: string }).bytes.toLowerCase();
  if (hex.length % 2 !== 0 || (hex.length > 0 && !/^[0-9a-f]+$/.test(hex))) {
    throw new Error(`${label}: invalid hex bytes`);
  }
  return hex;
}

function decodeCredential(node: unknown, label: string): Credential {
  const c = expectConstr(node, label);
  if (c.fields.length !== 1) {
    throw new Error(`${label}: credential must have 1 field`);
  }
  const hash = expectBytes(c.fields[0], `${label}.hash`);
  if (hash.length !== 56) {
    throw new Error(`${label}: credential hash must be 28 bytes (56 hex chars)`);
  }
  if (c.constructor === 0) {
    return { type: "VerificationKey", hash };
  }
  if (c.constructor === 1) {
    return { type: "Script", hash };
  }
  throw new Error(`${label}: unknown credential constructor ${c.constructor}`);
}

function decodeAssetId(node: unknown, label: string): AssetId {
  const c = expectConstr(node, label, 0);
  if (c.fields.length !== 2) {
    throw new Error(`${label}: AssetId must have 2 fields`);
  }
  return {
    policy: expectBytes(c.fields[0], `${label}.policy`),
    name: expectBytes(c.fields[1], `${label}.name`),
  };
}

function decodePreprodAddress(node: unknown, label: string): string {
  const c = expectConstr(node, label, 0);
  if (c.fields.length !== 2) {
    throw new Error(`${label}: Address must have 2 fields`);
  }
  const payment = decodeCredential(c.fields[0], `${label}.payment`);
  const paymentPart = {
    type:
      payment.type === "VerificationKey"
        ? CredentialType.KeyHash
        : CredentialType.ScriptHash,
    hash: Hash28ByteBase16(payment.hash),
  };

  const stakeOpt = expectConstr(c.fields[1], `${label}.stake`);
  if (stakeOpt.constructor === 1) {
    const ent = EnterpriseAddress.fromCredentials(NetworkId.Testnet, paymentPart);
    return Address.fromBytes(HexBlob(ent.toAddress().toBytes())).toBech32();
  }
  if (stakeOpt.constructor === 0 && stakeOpt.fields.length === 1) {
    const inlineStake = expectConstr(stakeOpt.fields[0], `${label}.stake.inline`, 0);
    if (inlineStake.fields.length === 1) {
      const stake = decodeCredential(inlineStake.fields[0], `${label}.stake.cred`);
      const delegationPart = {
        type:
          stake.type === "VerificationKey"
            ? CredentialType.KeyHash
            : CredentialType.ScriptHash,
        hash: Hash28ByteBase16(stake.hash),
      };
      const base = BaseAddress.fromCredentials(
        NetworkId.Testnet,
        paymentPart,
        delegationPart
      );
      return Address.fromBytes(HexBlob(base.toAddress().toBytes())).toBech32();
    }
  }
  throw new Error(`${label}: unsupported stake credential encoding`);
}

function decodeOracleReference(node: unknown): OracleReference {
  const c = expectConstr(node, "VaultPolicy.oracle", 0);
  if (c.fields.length !== 8) {
    throw new Error(`VaultPolicy.oracle: expected 8 fields, got ${c.fields.length}`);
  }
  return {
    policy: expectBytes(c.fields[0], "oracle.policy"),
    name: expectBytes(c.fields[1], "oracle.name"),
    script: expectBytes(c.fields[2], "oracle.script"),
    updater: decodeCredential(c.fields[3], "oracle.updater"),
    offer: decodeAssetId(c.fields[4], "oracle.offer"),
    ask: decodeAssetId(c.fields[5], "oracle.ask"),
    offer_decimals: expectSafeInt(c.fields[6], "oracle.offer_decimals"),
    ask_decimals: expectSafeInt(c.fields[7], "oracle.ask_decimals"),
  };
}

function decodeVaultPolicy(node: unknown): VaultPolicy {
  const c = expectConstr(node, "VaultDatum.policy", 0);
  if (c.fields.length !== 15) {
    throw new Error(`VaultDatum.policy: expected 15 fields, got ${c.fields.length}`);
  }
  const orderScript = expectBytes(c.fields[2], "policy.order_script");
  return {
    oracle: decodeOracleReference(c.fields[0]),
    adapter_script: expectBytes(c.fields[1], "policy.adapter_script"),
    order_marker_policy: orderScript,
    order_script: orderScript,
    max_oracle_age_ms: expectSafeInt(c.fields[3], "policy.max_oracle_age_ms"),
    max_validity_ms: expectSafeInt(c.fields[4], "policy.max_validity_ms"),
    max_order_lifetime_ms: expectSafeInt(c.fields[5], "policy.max_order_lifetime_ms"),
    max_slippage_bps: expectSafeInt(c.fields[6], "policy.max_slippage_bps"),
    max_trades_per_day: expectSafeInt(c.fields[7], "policy.max_trades_per_day"),
    max_trade_lovelace: expectBigInt(c.fields[8], "policy.max_trade_lovelace").toString(),
    max_daily_lovelace: expectBigInt(c.fields[9], "policy.max_daily_lovelace").toString(),
    max_batcher_fee_lovelace: expectBigInt(
      c.fields[10],
      "policy.max_batcher_fee_lovelace"
    ).toString(),
    max_order_deposit_lovelace: expectBigInt(
      c.fields[11],
      "policy.max_order_deposit_lovelace"
    ).toString(),
    min_vault_lovelace: expectBigInt(c.fields[12], "policy.min_vault_lovelace").toString(),
    max_trade_bps: expectSafeInt(c.fields[13], "policy.max_trade_bps"),
    cooldown_ms: expectSafeInt(c.fields[14], "policy.cooldown_ms"),
  };
}

function decodeAgentOption(node: unknown): AgentCredential | null {
  const opt = expectConstr(node, "VaultDatum.agent");
  if (opt.constructor === 1 && opt.fields.length === 0) {
    return null;
  }
  if (opt.constructor === 0 && opt.fields.length === 1) {
    const agent = expectConstr(opt.fields[0], "AgentCredential", 0);
    if (agent.fields.length !== 2) {
      throw new Error("AgentCredential: expected 2 fields");
    }
    return {
      type: "AgentKey",
      key: expectBytes(agent.fields[0], "AgentCredential.key"),
      valid_until_ms: expectSafeInt(agent.fields[1], "AgentCredential.valid_until_ms"),
    };
  }
  throw new Error(`VaultDatum.agent: invalid Option constructor ${opt.constructor}`);
}

function decodePendingOrder(node: unknown): PendingOrder {
  const c = expectConstr(node, "PendingOrder", 0);
  // ABI v4 on-chain/lib/vault/model.ak PendingOrder has 9 fields:
  // (order_id, asset_in, amount_in, expected_min_out, deadline, nonce, oracle_sequence, batcher_fee_lovelace, order_deposit_lovelace)
  if (c.fields.length === 9) {
    return {
      marker_name: expectBytes(c.fields[0], "PendingOrder.order_id"),
      offered_atoms: expectBigInt(c.fields[2], "PendingOrder.amount_in").toString(),
      min_out_atoms: expectBigInt(c.fields[3], "PendingOrder.expected_min_out").toString(),
      expires_at_ms: expectSafeInt(c.fields[4], "PendingOrder.deadline"),
      submitted_nonce: expectSafeInt(c.fields[5], "PendingOrder.nonce"),
      oracle_sequence: expectSafeInt(c.fields[6], "PendingOrder.oracle_sequence"),
      batcher_fee_lovelace: expectBigInt(
        c.fields[7],
        "PendingOrder.batcher_fee_lovelace"
      ).toString(),
      order_deposit_lovelace: expectBigInt(
        c.fields[8],
        "PendingOrder.order_deposit_lovelace"
      ).toString(),
    };
  }
  // Legacy 8-field PendingOrder
  if (c.fields.length === 8) {
    return {
      marker_name: expectBytes(c.fields[0], "PendingOrder.marker_name"),
      submitted_nonce: expectSafeInt(c.fields[1], "PendingOrder.submitted_nonce"),
      offered_atoms: expectBigInt(c.fields[2], "PendingOrder.offered_atoms").toString(),
      min_out_atoms: expectBigInt(c.fields[3], "PendingOrder.min_out_atoms").toString(),
      oracle_sequence: expectSafeInt(c.fields[4], "PendingOrder.oracle_sequence"),
      expires_at_ms: expectSafeInt(c.fields[5], "PendingOrder.expires_at_ms"),
      batcher_fee_lovelace: expectBigInt(
        c.fields[6],
        "PendingOrder.batcher_fee_lovelace"
      ).toString(),
      order_deposit_lovelace: expectBigInt(
        c.fields[7],
        "PendingOrder.order_deposit_lovelace"
      ).toString(),
    };
  }
  throw new Error(`PendingOrder: expected 9 or 8 fields, got ${c.fields.length}`);
}

function decodeVaultStatus(node: unknown): VaultStatus {
  const c = expectConstr(node, "VaultDatum.status");
  if (c.constructor === 0 && c.fields.length === 0) {
    return { tag: "Idle" };
  }
  if (c.constructor === 1 && c.fields.length === 1) {
    return {
      tag: "PendingRebalance",
      order: decodePendingOrder(c.fields[0]),
    };
  }
  throw new Error(`VaultDatum.status: invalid constructor ${c.constructor}`);
}

function decodeOptionInt(node: unknown, label: string): number | null {
  const opt = expectConstr(node, label);
  if (opt.constructor === 1 && opt.fields.length === 0) {
    return null;
  }
  if (opt.constructor === 0 && opt.fields.length === 1) {
    return expectSafeInt(opt.fields[0], `${label}.some`);
  }
  throw new Error(`${label}: invalid Option<Int> constructor ${opt.constructor}`);
}

/**
 * Decodes Blockfrost JSON PlutusData (`{ constructor: 0, fields: [...] }`) into ABI v4 `VaultDatum`.
 */
export function decodeVaultDatumJson(jsonDatum: unknown): VaultDatum {
  const root = expectConstr(jsonDatum, "VaultDatum", 0);
  if (root.fields.length !== 12) {
    throw new Error(`VaultDatum: expected 12 fields, got ${root.fields.length}`);
  }
  const version = expectSafeInt(root.fields[0], "VaultDatum.version");
  if (version !== EXPECTED_VAULT_ABI_VERSION) {
    throw new Error(
      `VaultDatum.version: expected ABI v${EXPECTED_VAULT_ABI_VERSION}, got ${version}`
    );
  }
  return {
    version: EXPECTED_VAULT_ABI_VERSION,
    owner: decodeCredential(root.fields[1], "VaultDatum.owner"),
    payout: decodePreprodAddress(root.fields[2], "VaultDatum.payout"),
    policy: decodeVaultPolicy(root.fields[3]),
    policy_version: expectSafeInt(root.fields[4], "VaultDatum.policy_version"),
    agent: decodeAgentOption(root.fields[5]),
    nonce: expectSafeInt(root.fields[6], "VaultDatum.nonce"),
    budget_day: expectSafeInt(root.fields[7], "VaultDatum.budget_day"),
    trades_used: expectSafeInt(root.fields[8], "VaultDatum.trades_used"),
    lovelace_used: expectBigInt(root.fields[9], "VaultDatum.lovelace_used").toString(),
    status: decodeVaultStatus(root.fields[10]),
    last_execution_end_ms: decodeOptionInt(
      root.fields[11],
      "VaultDatum.last_execution_end_ms"
    ),
  };
}

/**
 * Decodes canonical PlutusData CBOR hex into ABI v4 `VaultDatum` via `@meshsdk/core-cst`.
 */
export function decodeVaultDatumCbor(cborHex: string): VaultDatum {
  const clean = cborHex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error("Malformed VaultDatum CBOR hex");
  }
  const hex = HexBlob(clean);
  const reader = new Serialization.CborReader(hex);
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0) {
    throw new Error("Malformed VaultDatum CBOR: trailing bytes detected");
  }
  const pd = Serialization.PlutusData.fromCbor(hex);
  return decodeVaultDatumJson(plutusDataToJson(pd));
}

/**
 * Accepts Blockfrost CBOR hex string, Blockfrost JSON PlutusData, or an already-decoded
 * VaultDatum object. Returns `null` if decoding fails.
 */
export function decodeInlineVaultDatum(inlineDatum: unknown): VaultDatum | null {
  if (!inlineDatum) return null;
  if (typeof inlineDatum === "string") {
    try {
      return decodeVaultDatumCbor(inlineDatum);
    } catch {
      return null;
    }
  }
  if (typeof inlineDatum === "object") {
    const rec = inlineDatum as Record<string, unknown>;
    if (typeof rec.constructor === "number" && Array.isArray(rec.fields)) {
      try {
        return decodeVaultDatumJson(rec);
      } catch {
        return null;
      }
    }
    // Already-decoded VaultDatum object shape
    if ("version" in rec && "policy" in rec && "owner" in rec) {
      return rec as unknown as VaultDatum;
    }
  }
  return null;
}

function assetMetadataFromId(id: AssetId, decimals: number): AssetMetadata {
  if (id.policy === "" && id.name === "") {
    return {
      id: { policy: "", name: "" },
      ticker: "tADA",
      name: "Cardano Preprod tADA",
      decimals,
      demoUsdPrice: 0,
    };
  }
  const ticker = hexToAsciiTicker(id.name);
  return {
    id,
    ticker,
    name: `${ticker} (${id.policy.slice(0, 8)}...)`,
    decimals,
    demoUsdPrice: 0,
  };
}

function assetBalanceFromUtxo(
  assets: { unit: string; quantity: string }[],
  id: AssetId
): string {
  const targetUnit =
    id.policy === "" && id.name === ""
      ? "lovelace"
      : `${id.policy}${id.name}`.toLowerCase();
  let total = 0n;
  for (const a of assets) {
    if (a.unit.toLowerCase() === targetUnit) {
      total += BigInt(a.quantity);
    }
  }
  return total.toString();
}

/**
 * Builds a live Preprod `VaultRecord` (`isDemoData: false`) from a validated on-chain UTxO
 * and its decoded ABI v4 `VaultDatum`.
 */
export function buildPreprodVaultRecord(params: {
  txHash: string;
  outputIndex: number;
  assets: { unit: string; quantity: string }[];
  datum: VaultDatum;
  threadNftPolicy: string;
  threadNftName: string;
}): VaultRecord {
  const { txHash, outputIndex, assets, datum, threadNftPolicy, threadNftName } = params;
  const offerAsset = assetMetadataFromId(
    datum.policy.oracle.offer,
    datum.policy.oracle.offer_decimals
  );
  const askAsset = assetMetadataFromId(
    datum.policy.oracle.ask,
    datum.policy.oracle.ask_decimals
  );

  const offerFree = assetBalanceFromUtxo(assets, offerAsset.id);
  const askFree = assetBalanceFromUtxo(assets, askAsset.id);
  const escrowCommitted =
    datum.status.tag === "PendingRebalance"
      ? datum.status.order.offered_atoms
      : "0";

  const holdings: AssetHolding[] = [
    {
      asset: offerAsset,
      vaultFreeAtoms: offerFree,
      escrowCommittedAtoms: escrowCommitted,
      targetWeightPct: 50,
    },
    {
      asset: askAsset,
      vaultFreeAtoms: askFree,
      escrowCommittedAtoms: "0",
      targetWeightPct: 50,
    },
  ];

  const oracleDatum: OracleDatum = {
    version: 1,
    offer: datum.policy.oracle.offer,
    ask: datum.policy.oracle.ask,
    offer_decimals: datum.policy.oracle.offer_decimals,
    ask_decimals: datum.policy.oracle.ask_decimals,
    numerator: "0",
    denominator: "1",
    observed_at_ms: 0,
    sequence: 0,
  };

  return {
    id: `preprod-${txHash.slice(0, 12)}-${outputIndex}`,
    name: `Preprod Vault · ${offerAsset.ticker} / ${askAsset.ticker}`,
    threadNftPolicy,
    threadNftName,
    vaultRef: { transaction_id: txHash, output_index: outputIndex },
    datum,
    oracleDatum,
    offerAsset,
    askAsset,
    holdings,
    demoPortfolioValueUsd: 0,
    demoVaultFreeValueUsd: 0,
    demoEscrowCommittedValueUsd: 0,
    lastRebalanceAtMs: datum.last_execution_end_ms,
    lastRebalanceSummary:
      datum.status.tag === "PendingRebalance"
        ? `Pending rebalance order (${datum.status.order.marker_name.slice(0, 12)}...)`
        : null,
    isDemoData: false,
  };
}
