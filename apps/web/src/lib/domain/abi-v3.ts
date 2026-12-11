/**
 * Plutus Data Serialization & Hash Verification for MANDATE ABI v3 (PR #8).
 *
 * Uses `@meshsdk/core-cst` (`Address`, `toPlutusData`, `resolveDataHash`) —
 * matching Aiken v1.1.24 / Mesh v2.0.1 encoding byte-for-byte.
 *
 * Reference vectors from PR #8 (`3e18df0450f3412e811e708c2f7b72504d9a1475`,
 * `off-chain/src/vault/abi.test.ts`):
 * - VaultPolicy hash:   `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`
 * - VaultDatum v3 hash: `4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f`
 */

import { Address, resolveDataHash, toPlutusData } from "@meshsdk/core-cst";
import type { AssetId, Credential, VaultDatum, VaultPolicy } from "@/lib/types/m01";

export const PR8_POLICY_HASH_VECTOR =
  "cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4";
export const PR8_VAULT_DATUM_V3_HASH_VECTOR =
  "4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f";

type MeshData =
  | string
  | number
  | bigint
  | { alternative: number; fields: MeshData[] };

function conStr(alternative: number, fields: MeshData[]): MeshData {
  return { alternative, fields };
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

/**
 * Encodes a Bech32 Cardano address into Plutus V3 Address Data matching
 * `off-chain/src/vault/builders.ts` `payoutData(address)`.
 */
function addressData(bech32Address: string): MeshData {
  const addr = Address.fromBech32(bech32Address);
  const props = addr.getProps();
  if (!props.paymentPart) {
    throw new Error("Vault payout address requires a payment credential");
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
      : conStr(1, [
          conStr(0, [
            datum.status.order.marker_name,
            BigInt(datum.status.order.submitted_nonce),
            BigInt(datum.status.order.offered_atoms),
            BigInt(datum.status.order.min_out_atoms),
            BigInt(datum.status.order.oracle_sequence),
            BigInt(datum.status.order.expires_at_ms),
            BigInt(datum.status.order.batcher_fee_lovelace),
            BigInt(datum.status.order.order_deposit_lovelace),
          ]),
        ]);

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

export function serializeVaultPolicyV3Cbor(policy: VaultPolicy): string {
  return String(toPlutusData(buildVaultPolicyV3Data(policy) as never).toCbor());
}

export function hashVaultPolicyV3(policy: VaultPolicy): string {
  return resolveDataHash(buildVaultPolicyV3Data(policy) as never).toLowerCase();
}

export function hashVaultDatumV3(datum: VaultDatum): string {
  return resolveDataHash(buildVaultDatumV3Data(datum) as never).toLowerCase();
}
