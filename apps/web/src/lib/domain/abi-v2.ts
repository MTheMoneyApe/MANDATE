/**
 * Plutus Data Serialization & Hash Verification for MANDATE ABI v2 (PR #6).
 *
 * Uses `@meshsdk/core-cst` (`toPlutusData`, `resolveDataHash`) — the exact
 * canonical MeshJS v2.0.1 / Aiken v1.1.24 Plutus Data encoder.
 *
 * Reference vector from PR #6 (`656883052e4188dd0bfd3d1e33092da93f7135fe`):
 * `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`
 */

import { resolveDataHash, toPlutusData } from "@meshsdk/core-cst";
import type { AssetId, Credential, VaultPolicy } from "@/lib/types/m01";

type MeshData =
  | string
  | number
  | bigint
  | { alternative: number; fields: MeshData[] };

function conStr(alternative: number, fields: MeshData[]): MeshData {
  return { alternative, fields };
}

function credentialData(cred: Credential): MeshData {
  return cred.type === "VerificationKey"
    ? conStr(0, [cred.hash])
    : conStr(1, [cred.hash]);
}

function assetIdData(asset: AssetId): MeshData {
  return conStr(0, [asset.policy, asset.name]);
}

/**
 * Builds canonical Mesh Data for `VaultPolicy` (ABI v2) in exact constructor
 * and field order of `on-chain/lib/vault/model.ak` (PR #6).
 */
export function buildVaultPolicyV2Data(policy: VaultPolicy): MeshData {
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

export function serializeVaultPolicyV2Cbor(policy: VaultPolicy): string {
  const data = buildVaultPolicyV2Data(policy);
  return String(toPlutusData(data as never).toCbor());
}

/**
 * Computes the canonical Blake2b-256 Plutus Data hash of an ABI v2 VaultPolicy.
 */
export function hashVaultPolicyV2(policy: VaultPolicy): string {
  const data = buildVaultPolicyV2Data(policy);
  return resolveDataHash(data as never).toLowerCase();
}
