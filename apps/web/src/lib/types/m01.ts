/**
 * MANDATE M01 On-Chain ABI Mirror Types
 *
 * Aligned 1:1 with `experiments/m01-vault/lib/model.ak` and `docs/M01_VAULT_SPEC.md`.
 * Arbitrary-precision integers (atoms, lovelace, rational numerator/denominator,
 * POSIX ms timestamps) are represented as decimal strings (`DecimalString`) in JSON/UI
 * fixtures and converted to `bigint` for deterministic arithmetic.
 */

export type HexString = string;
export type DecimalString = string;
export type PosixMs = number;

export type PolicyId = HexString;
export type AssetName = HexString;
export type ScriptHash = HexString;
export type VerificationKeyHash = HexString;
export type Bech32Address = string;

export interface OutputReference {
  transaction_id: HexString;
  output_index: number;
}

export type Credential =
  | { type: "VerificationKey"; hash: VerificationKeyHash }
  | { type: "Script"; hash: ScriptHash };

/**
 * AssetId: (policy, name).
 * ADA is represented as { policy: "", name: "" } with 6 decimals.
 */
export interface AssetId {
  policy: PolicyId;
  name: AssetName;
}

export interface AgentCredential {
  type: "AgentKey";
  key: VerificationKeyHash;
  /** Exclusive upper bound in POSIX ms. */
  valid_until_ms: PosixMs;
}

export interface OracleReference {
  policy: PolicyId;
  name: AssetName;
  script: ScriptHash;
  updater: Credential;
  offer: AssetId;
  ask: AssetId;
  offer_decimals: number;
  ask_decimals: number;
}

export interface OracleDatum {
  version: 1;
  offer: AssetId;
  ask: AssetId;
  offer_decimals: number;
  ask_decimals: number;
  /** Canonical reduced positive rational numerator (ask human units per 1 offer human unit). */
  numerator: DecimalString;
  /** Canonical reduced positive rational denominator. */
  denominator: DecimalString;
  observed_at_ms: PosixMs;
  sequence: number;
}

export interface VaultPolicy {
  oracle: OracleReference;
  adapter_script: ScriptHash;
  order_marker_policy: PolicyId;
  max_oracle_age_ms: number;
  max_validity_ms: number;
  max_order_lifetime_ms: number;
  /** Integer basis points, strictly < 10_000. */
  max_slippage_bps: number;
  max_trades_per_day: number;
  max_trade_lovelace: DecimalString;
  max_daily_lovelace: DecimalString;
  max_batcher_fee_lovelace: DecimalString;
  max_order_deposit_lovelace: DecimalString;
  min_vault_lovelace: DecimalString;
}

export interface PendingOrder {
  marker_name: AssetName;
  submitted_nonce: number;
  offered_atoms: DecimalString;
  min_out_atoms: DecimalString;
  oracle_sequence: number;
  expires_at_ms: PosixMs;
  batcher_fee_lovelace: DecimalString;
  order_deposit_lovelace: DecimalString;
}

export type VaultStatus =
  | { tag: "Idle" }
  | { tag: "PendingRebalance"; order: PendingOrder };

export interface VaultDatum {
  version: 1;
  owner: Credential;
  payout: Bech32Address;
  policy: VaultPolicy;
  policy_version: number;
  agent: AgentCredential | null;
  nonce: number;
  /** UTC day index: floor(L / 86_400_000). */
  budget_day: number;
  trades_used: number;
  lovelace_used: DecimalString;
  status: VaultStatus;
}

export interface RebalanceIntent {
  vault_ref: OutputReference;
  expected_nonce: number;
  policy_version: number;
  oracle_ref: OutputReference;
  oracle_sequence: number;
  offer: AssetId;
  ask: AssetId;
  offered_atoms: DecimalString;
  min_out_atoms: DecimalString;
  order_expires_at_ms: PosixMs;
  expires_at_ms: PosixMs;
}

export type VaultActionType =
  | "CreateVault"
  | "Deposit"
  | "SubmitRebalance"
  | "SettleRebalance"
  | "CancelRebalance"
  | "RevokeAgent"
  | "UpdatePolicy"
  | "EmergencyWithdraw"
  | "CloseVault";

export type ThreadActionType = "CreateVault" | "BurnVault";
