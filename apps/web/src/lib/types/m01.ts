/**
 * MANDATE On-Chain ABI v4 Mirror Types
 *
 * Aligned 1:1 with M11-G.4 (`685c793424ad6e5163d07a970c45fd237145b65b`) & M11-G.5:
 * - `on-chain/lib/vault/model.ak` (ABI v4)
 * - `on-chain/validators/minswap_v2_adapter.ak`
 * - `on-chain/lib/vault/settings.ak` & `oracle.ak` (`MANDATE_ORACLE_V1` `FeedDatum`)
 *
 * Changes in ABI v4 vs v3:
 * - `VaultDatum.version` bumped to `4` (v1, v2, and v3 datums are rejected for execution).
 * - Bounded `batcher_fee_lovelace <= policy.max_batcher_fee_lovelace` & `Settings.global_max_batcher_fee_lovelace`.
 * - Dedicated `MinswapV2Adapter` with `OrderCanceller` (`CancellerOwner | CancellerAdapter`, never `agent_pkh`).
 * - `MANDATE_ORACLE_V1` `FeedDatum` authenticated against `Settings.authorized_oracles`.
 */

export const EXPECTED_VAULT_ABI_VERSION = 4 as const;
export const LEGACY_VAULT_ABI_V3_VERSION = 3 as const;

export type MarketState = "DISCOVERED" | "VERIFIED" | "UNSUPPORTED" | "BLOCKED";
export type DataProvenance = "REAL_PREPROD_DISCOVERY" | "SYNTHETIC_FIXTURE";

export interface MarketReadinessSnapshot {
  network: "preprod" | "yaci" | "mainnet";
  dexProtocol: string;
  pair: string;
  state: MarketState;
  provenance: DataProvenance;
  executionAuthorized: boolean;
  abiVersion: number;
  poolRef?: string;
  oracleSource?: string;
  evidenceHash?: string;
  reasons: string[];
}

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

export type OrderCanceller =
  | { tag: "CancellerOwner"; owner_pkh: VerificationKeyHash }
  | { tag: "CancellerAdapter"; adapter_script: ScriptHash }
  | { tag: "CancellerAgent"; agent_pkh: VerificationKeyHash }
  | { tag: "CancellerOther"; credential: Credential };

export interface VaultPolicy {
  oracle: OracleReference;
  adapter_script: ScriptHash;
  order_marker_policy: PolicyId;
  /** ABI v4: Minswap V2 Order script hash. */
  order_script?: ScriptHash;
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
  /** ABI v4: Order canceller (Owner or MinswapV2Adapter after deadline; never agent_pkh). */
  canceller?: OrderCanceller;
}

export type VaultStatus =
  | { tag: "Idle" }
  | { tag: "PendingRebalance"; order: PendingOrder };

export interface VaultDatum {
  /** ABI v4 requires version === 4 (version 3 kept in union for legacy PR #8 vector tests). */
  version: 3 | 4;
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
  /** Exclusive upper bound (U) of the last execution validity window, or null on CreateVault. */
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
