//// Financial guards shared by the preview and the Minswap V2 order Submit.

use aiken/collection/list
use cardano/address
use cardano/assets
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use vault/accounting
use vault/model.{
  AgentKey, Idle, PendingOrder, PendingRebalance, RebalanceIntent, VaultDatum,
}
use vault/oracle
use vault/settings.{VaultSettings}

pub fn check(
  vault_ref: OutputReference,
  thread_policy: assets.PolicyId,
  thread_name: assets.AssetName,
  intent: RebalanceIntent,
  vault_settings: VaultSettings,
  tx: Transaction,
) -> Bool {
  check_with_order(
    vault_ref,
    thread_policy,
    thread_name,
    intent,
    None,
    vault_settings,
    tx,
  )
}

pub fn check_with_order(
  vault_ref: OutputReference,
  thread_policy: assets.PolicyId,
  thread_name: assets.AssetName,
  intent: RebalanceIntent,
  order: Option<PendingOrder>,
  vault_settings: VaultSettings,
  tx: Transaction,
) -> Bool {
  let address = address.from_script(thread_policy)
  expect [input] = list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == address.payment_credential },
  )
  expect input.output_reference == vault_ref && intent.vault_ref == vault_ref
  expect input.output.address == address
  expect [continuation] = list.filter(
    tx.outputs,
    fn(output) {
      output.address.payment_credential == address.payment_credential
    },
  )
  expect continuation.address == address
  expect
    input.output.reference_script == None && continuation.reference_script == None
  expect
    tx.certificates == [] && tx.withdrawals == [] && tx.votes == [] && tx.proposal_procedures == [] && tx.treasury_donation == None
  expect
    list.all(
      tx.inputs,
      fn(other) {
        other.output_reference == vault_ref || when
          other.output.address.payment_credential
        is {
          address.VerificationKey(_) ->
            assets.restricted_to(other.output.value, [thread_policy]) == assets.zero
          _ -> False
        }
      },
    )
  expect
    list.all(
      tx.outputs,
      fn(output) {
        output.address == address || assets.restricted_to(
          output.value,
          [thread_policy],
        ) == assets.zero
      },
    )
  let nft = assets.from_asset(thread_policy, thread_name, 1)
  expect assets.restricted_to(input.output.value, [thread_policy]) == nft
  expect assets.restricted_to(continuation.value, [thread_policy]) == nft
  expect InlineDatum(raw) = input.output.datum
  expect current: VaultDatum = raw
  expect InlineDatum(next_raw) = continuation.datum
  expect next: VaultDatum = next_raw
  expect current.version == 4 && current.status == Idle
  expect !vault_settings.pause_protocol
  expect tx.mint == assets.zero
  let (next_status, fee_and_deposit) = when order is {
    None -> (Idle, 0)
    Some(pending) -> {
      expect
        pending.batcher_fee_lovelace > 0 && pending.batcher_fee_lovelace <= current.policy.max_batcher_fee_lovelace && pending.batcher_fee_lovelace <= vault_settings.global_max_batcher_fee_lovelace
      expect
        pending.order_deposit_lovelace >= 0 && pending.order_deposit_lovelace <= current.policy.max_order_deposit_lovelace
      (
        PendingRebalance(pending),
        pending.batcher_fee_lovelace + pending.order_deposit_lovelace,
      )
    }
  }
  expect Some(AgentKey { key, .. }) = current.agent
  expect list.has(tx.extra_signatories, key)
  expect
    current.nonce == intent.expected_nonce && current.policy_version == intent.policy_version
  expect Some((start, end)) = accounting.finite_window(
    tx.validity_range,
    current.policy.max_validity_ms,
  )
  expect end <= intent.expires_at_ms && end <= intent.order_expires_at_ms
  expect
    intent.order_expires_at_ms - start <= current.policy.max_order_lifetime_ms
  let price = oracle.fresh_price(
    current.policy,
    vault_settings,
    intent.oracle_ref,
    intent.oracle_sequence,
    tx,
  )
  expect intent.offer == price.offer && intent.ask == price.ask
  let offered = intent.offered_atoms
  expect offered > 0
  let expected_continuation = input.output.value
    |> assets.add(price.offer.policy, price.offer.name, -offered)
    |> assets.add(#"", #"", -fee_and_deposit)
  expect continuation.value == expected_continuation
  expect
    intent.min_out_atoms >= oracle.ceil_quote(
      offered,
      price,
      current.policy.max_slippage_bps,
    )
  expect
    assets.lovelace_of(continuation.value) >= current.policy.min_vault_lovelace
  let charge = if oracle.is_ada(price.offer) {
    offered
  } else {
    oracle.ceil_quote(offered, price, 0)
  }
  let capital = oracle.offer_capital_lovelace(input.output.value, price)
  expect Some((day, count, used)) = accounting.quote_charge(
    current,
    tx.validity_range,
    current.last_execution_end_ms,
    charge,
    capital,
  )
  next == VaultDatum {
    ..current,
    status: next_status,
    nonce: current.nonce + 1,
    last_execution_end_ms: Some(end),
    budget_day: day,
    trades_used: count,
    lovelace_used: used,
  }
}
