//// MANDATE Vault ABI v3. Appends the last execution window end to VaultDatum.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

pub type AssetId {
  policy: ByteArray,
  name: AssetName,
}

pub type AgentCredential {
  AgentKey { key: VerificationKeyHash, valid_until_ms: Int }
}

pub type OracleReference {
  policy: PolicyId,
  name: AssetName,
  script: ScriptHash,
  updater: Credential,
  offer: AssetId,
  ask: AssetId,
  offer_decimals: Int,
  ask_decimals: Int,
}

pub type OracleDatum {
  version: Int,
  offer: AssetId,
  ask: AssetId,
  offer_decimals: Int,
  ask_decimals: Int,
  numerator: Int,
  denominator: Int,
  observed_at_ms: Int,
  sequence: Int,
}

pub type FeedDatum {
  updater: VerificationKeyHash,
  observation: OracleDatum,
}

pub type VaultPolicy {
  oracle: OracleReference,
  adapter_script: ScriptHash,
  order_marker_policy: PolicyId,
  max_oracle_age_ms: Int,
  max_validity_ms: Int,
  max_order_lifetime_ms: Int,
  max_slippage_bps: Int,
  max_trades_per_day: Int,
  max_trade_lovelace: Int,
  max_daily_lovelace: Int,
  max_batcher_fee_lovelace: Int,
  max_order_deposit_lovelace: Int,
  min_vault_lovelace: Int,
  max_trade_bps: Int,
  cooldown_ms: Int,
}

pub type PendingOrder {
  marker_name: AssetName,
  submitted_nonce: Int,
  offered_atoms: Int,
  min_out_atoms: Int,
  oracle_sequence: Int,
  expires_at_ms: Int,
  batcher_fee_lovelace: Int,
  order_deposit_lovelace: Int,
}

pub type EscrowDatum {
  source: OutputReference,
  vault_policy: PolicyId,
  thread_name: AssetName,
  policy_version: Int,
  receiver: Address,
  canceller: Credential,
  offer: AssetId,
  ask: AssetId,
  order: PendingOrder,
}

pub type EscrowAction {
  OpenOrder
  ResolveOrder
}

pub type VaultStatus {
  Idle
  PendingRebalance(PendingOrder)
}

pub type VaultDatum {
  version: Int,
  owner: Credential,
  payout: Address,
  policy: VaultPolicy,
  policy_version: Int,
  agent: Option<AgentCredential>,
  nonce: Int,
  budget_day: Int,
  trades_used: Int,
  lovelace_used: Int,
  status: VaultStatus,
  last_execution_end_ms: Option<Int>,
}

pub type RebalanceIntent {
  vault_ref: OutputReference,
  expected_nonce: Int,
  policy_version: Int,
  oracle_ref: OutputReference,
  oracle_sequence: Int,
  offer: AssetId,
  ask: AssetId,
  offered_atoms: Int,
  min_out_atoms: Int,
  order_expires_at_ms: Int,
  expires_at_ms: Int,
}

pub type VaultAction {
  Deposit
  SubmitRebalance(RebalanceIntent)
  SettleRebalance
  CancelRebalance
  RevokeAgent
  UpdatePolicy
  EmergencyWithdraw
  CloseVault
}

pub type ThreadAction {
  CreateVault
  BurnVault
}
