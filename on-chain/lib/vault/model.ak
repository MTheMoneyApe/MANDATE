//// MANDATE Vault ABI v4. Minswap V2 settlement adapter and Settings-authenticated oracle/fees.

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

pub type OracleFormat {
  MandateFeedV1
  Charli3FeedV1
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
  order_script: ScriptHash,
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
  order_id: ByteArray,
  asset_in: AssetId,
  amount_in: Int,
  expected_min_out: Int,
  deadline: Int,
  nonce: Int,
  oracle_sequence: Int,
  batcher_fee_lovelace: Int,
  order_deposit_lovelace: Int,
}

/// Minswap V2 OrderAuthorizationMethod (Constr 0..3).
pub type AuthorizationMethod {
  Signature(VerificationKeyHash)
  SpendScript(ScriptHash)
  WithdrawScript(ScriptHash)
  MintScript(ScriptHash)
}

/// Minswap V2 ExtraOrderDatum (Constr 0..2).
pub type ExtraDatum {
  OrderNoDatum
  OrderDatumHash(ByteArray)
  OrderInlineDatumHash(ByteArray)
}

/// Minswap V2 SwapAmountOption (Constr 0..1).
pub type SwapAmount {
  SpecificAmount(Int)
  All(Int)
}

/// Minswap V2 OrderStep::SwapExactIn (Constr 0).
pub type OrderStep {
  SwapExactIn {
    a_to_b_direction: Bool,
    swap_amount: SwapAmount,
    minimum_receive: Int,
    killable: Bool,
  }
}

/// Real Minswap V2 OrderV2 (OrderDatum) matching minswap/minswap-dex-v2.
pub type MinswapOrderDatum {
  canceller: AuthorizationMethod,
  refund_receiver: Address,
  refund_receiver_datum: ExtraDatum,
  success_receiver: Address,
  success_receiver_datum: ExtraDatum,
  lp_asset: AssetId,
  step: OrderStep,
  max_batcher_fee: Int,
  expiry_setting_opt: Option<(Int, Int)>,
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
