/**
 * Plutus Data Serialization & Hash Verification for MANDATE ABI v3 + M02-D Escrow
 * (PR #8 `3e18df04` & PR #9 `1abf0d16`).
 *
 * Uses `@meshsdk/core-cst` (`Address`, `toPlutusData`, `resolveDataHash`) —
 * matching Aiken v1.1.24 / Mesh v2.0.1 encoding byte-for-byte.
 *
 * Reference vectors:
 * - VaultPolicy hash:    `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`
 * - VaultDatum v3 hash:  `4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f`
 * - Order marker name:   `da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994`
 */

import { Address, resolveDataHash, toPlutusData } from "@meshsdk/core-cst";
import type {
  AssetId,
  Credential,
  OutputReference,
  PendingOrder,
  VaultDatum,
  VaultPolicy,
} from "@/lib/types/m01";
import type { EscrowActionType, EscrowDatum } from "@/lib/types/escrow";

export const PR8_POLICY_HASH_VECTOR =
  "cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4";
export const PR8_VAULT_DATUM_V3_HASH_VECTOR =
  "4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f";
export const PR9_ORDER_MARKER_VECTOR =
  "da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994";

export const ESCROW_ACTION_CONSTRUCTOR: Record<EscrowActionType, number> = {
  OpenOrder: 0,
  ResolveOrder: 1,
};

type MeshData =
  | string
  | number
  | bigint
  | { alternative: number; fields: MeshData[] };

function conStr(alternative: number, fields: MeshData[]): MeshData {
  return { alternative, fields };
}

function utf8ToHex(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function optionData<T>(value: T | null, encode: (v: T) => MeshData): MeshData {
  return value === null ? conStr(1, []) : conStr(0, [encode(value)]);
}

function credentialData(cred: Credential): MeshData {
  return cred.type === "VerificationKey"
    ? conStr(0, [cred.hash])
    : conStr(1, [cred.hash]);
}

function assetIdData(asset: AssetId): MeshData {
  return conStr(0, [asset.policy, asset.name]);
}

function outputRefData(ref: OutputReference): MeshData {
  return conStr(0, [ref.transaction_id, BigInt(ref.output_index)]);
}

function pendingOrderData(order: PendingOrder): MeshData {
  return conStr(0, [
    order.marker_name,
    BigInt(order.submitted_nonce),
    BigInt(order.offered_atoms),
    BigInt(order.min_out_atoms),
    BigInt(order.oracle_sequence),
    BigInt(order.expires_at_ms),
    BigInt(order.batcher_fee_lovelace),
    BigInt(order.order_deposit_lovelace),
  ]);
}

function addressData(bech32Address: string): MeshData {
  const addr = Address.fromBech32(bech32Address);
  const props = addr.getProps();
  if (!props.paymentPart) {
    throw new Error("Cardano address requires a payment credential");
  }
  const paymentCred: Credential =
    props.paymentPart.type === 0
      ? { type: "VerificationKey", hash: String(props.paymentPart.hash) }
      : { type: "Script", hash: String(props.paymentPart.hash) };

  let stakeField: MeshData = conStr(1, []);
  if (props.delegationPart) {
    const stakeCred: Credential =
      props.delegationPart.type === 0
        ? { type: "VerificationKey", hash: String(props.delegationPart.hash) }
        : { type: "Script", hash: String(props.delegationPart.hash) };
    stakeField = conStr(0, [conStr(0, [credentialData(stakeCred)])]);
  }

  return conStr(0, [credentialData(paymentCred), stakeField]);
}

/**
 * Derives the exact M02-D order marker asset name (32-byte Blake2b-256 hex)
 * matching `off-chain/src/vault/lifecycle.ts` `markerName(source, nonce)`.
 */
export function deriveOrderMarkerName(
  source: OutputReference,
  nonce: number | bigint
): string {
  const domainHex = utf8ToHex("MANDATE_ORDER_V1");
  const shape = conStr(0, [domainHex, outputRefData(source), BigInt(nonce)]);
  return resolveDataHash(shape as never).toLowerCase();
}

export function buildVaultPolicyV3Data(policy: VaultPolicy): MeshData {
  const o = policy.oracle;
  const oracleData = conStr(0, [
    o.policy,
    o.name,
    o.script,
    credentialData(o.updater),
    assetIdData(o.offer),
    assetIdData(o.ask),
    BigInt(o.offer_decimals),
    BigInt(o.ask_decimals),
  ]);

  return conStr(0, [
    oracleData,
    policy.adapter_script,
    policy.order_marker_policy,
    BigInt(policy.max_oracle_age_ms),
    BigInt(policy.max_validity_ms),
    BigInt(policy.max_order_lifetime_ms),
    BigInt(policy.max_slippage_bps),
    BigInt(policy.max_trades_per_day),
    BigInt(policy.max_trade_lovelace),
    BigInt(policy.max_daily_lovelace),
    BigInt(policy.max_batcher_fee_lovelace),
    BigInt(policy.max_order_deposit_lovelace),
    BigInt(policy.min_vault_lovelace),
    BigInt(policy.max_trade_bps),
    BigInt(policy.cooldown_ms),
  ]);
}

export function buildVaultDatumV3Data(datum: VaultDatum): MeshData {
  const agentField = optionData(datum.agent, (a) =>
    conStr(0, [a.key, BigInt(a.valid_until_ms)])
  );

  const statusField =
    datum.status.tag === "Idle"
      ? conStr(0, [])
      : conStr(1, [pendingOrderData(datum.status.order)]);

  const lastExecField = optionData(datum.last_execution_end_ms, (ms) =>
    BigInt(ms)
  );

  return conStr(0, [
    BigInt(datum.version),
    credentialData(datum.owner),
    addressData(datum.payout),
    buildVaultPolicyV3Data(datum.policy),
    BigInt(datum.policy_version),
    agentField,
    BigInt(datum.nonce),
    BigInt(datum.budget_day),
    BigInt(datum.trades_used),
    BigInt(datum.lovelace_used),
    statusField,
    lastExecField,
  ]);
}

/**
 * Builds canonical Mesh Data for `EscrowDatum` (PR #9 M02-D).
 */
export function buildEscrowDatumData(datum: EscrowDatum): MeshData {
  return conStr(0, [
    outputRefData(datum.source),
    datum.vault_policy,
    datum.thread_name,
    BigInt(datum.policy_version),
    addressData(datum.receiver),
    credentialData(datum.canceller),
    assetIdData(datum.offer),
    assetIdData(datum.ask),
    pendingOrderData(datum.order),
  ]);
}

export function serializeVaultPolicyV3Cbor(policy: VaultPolicy): string {
  return String(toPlutusData(buildVaultPolicyV3Data(policy) as never).toCbor());
}

export function serializeEscrowDatumCbor(datum: EscrowDatum): string {
  return String(toPlutusData(buildEscrowDatumData(datum) as never).toCbor());
}

export function hashVaultPolicyV3(policy: VaultPolicy): string {
  return resolveDataHash(buildVaultPolicyV3Data(policy) as never).toLowerCase();
}

export function hashVaultDatumV3(datum: VaultDatum): string {
  return resolveDataHash(buildVaultDatumV3Data(datum) as never).toLowerCase();
}

export function hashEscrowDatum(datum: EscrowDatum): string {
  return resolveDataHash(buildEscrowDatumData(datum) as never).toLowerCase();
}
