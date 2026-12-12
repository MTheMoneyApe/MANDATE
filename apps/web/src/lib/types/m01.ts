/**
 * MANDATE On-Chain ABI v3 Mirror Types
 *
 * Aligned 1:1 with PR #8 (`3e18df0450f3412e811e708c2f7b72504d9a1475`):
 * - `on-chain/lib/vault/model.ak` (ABI v3)
 * - `docs/M02_CHECKPOINT_C.md` & `docs/M01_VAULT_SPEC.md`
 *
 * Changes in ABI v3 vs v2:
 * - `VaultDatum.version` bumped to `3` (v1 and v2 datums are explicitly rejected).
 * - `VaultDatum` appends `last_execution_end_ms: PosixMs | null` (`Option<Int>`).
 * - Adds `FeedDatum { updater: VerificationKeyHash, observation: OracleDatum }`.
 */

export const EXPECTED_VAULT_ABI_VERSION = 3 as const;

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
  /** Canonical reduced positive rational numerator (<= 10^18). */
  numerator: DecimalString;
  /** Canonical reduced positive rational denominator (<= 10^18). */
  denominator: DecimalString;
  observed_at_ms: PosixMs;
  sequence: number;
}

/**
 * ABI v3 authenticated oracle feed inline datum (`on-chain/lib/vault/model.ak`).
 */
export interface FeedDatum {
  updater: VerificationKeyHash;
  observation: OracleDatum;
}

export interface VaultPolicy {
  oracle: OracleReference;
  adapter_script: ScriptHash;
  order_marker_policy: PolicyId;
  max_oracle_age_ms: number;
  max_validity_ms: number;
  max_order_lifetime_ms: number;
  /** Integer basis points in [0, 9_999]. */
  max_slippage_bps: number;
  max_trades_per_day: number;
  max_trade_lovelace: DecimalString;
  max_daily_lovelace: DecimalString;
  max_batcher_fee_lovelace: DecimalString;
  max_order_deposit_lovelace: DecimalString;
  min_vault_lovelace: DecimalString;
  /** Relative per-trade cap in basis points [1, 10_000] against offered-asset inventory. */
  max_trade_bps: number;
  /** Minimum POSIX ms cooldown between consecutive executions (>= 0). */
  cooldown_ms: number;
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
  /** ABI v3 requires version === 3. */
  version: 3;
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
  /** ABI v3: Exclusive upper bound (U) of the last execution validity window, or null on CreateVault. */
  last_execution_end_ms: PosixMs | null;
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
