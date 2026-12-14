//// Minswap V2 order submission and settlement/cancellation adapter checks.
//// Network fees are funded outside the vault.

use aiken/builtin
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use vault/accounting
use vault/execution
use vault/model.{
  CancellerAdapter, CancellerOther, CancellerOwner, Idle, MinswapOrderDatum,
  OrderCanceller, PendingOrder, PendingRebalance, RebalanceIntent, VaultDatum,
}
use vault/settings.{VaultSettings}

type MarkerIdentity {
  domain: ByteArray,
  source: OutputReference,
  nonce: Int,
}

pub fn order_id(source: OutputReference, nonce: Int) -> ByteArray {
  blake2b_256(
    builtin.serialise_data(
      MarkerIdentity { domain: "MANDATE_ORDER_V1", source, nonce },
    ),
  )
}

pub fn read(output: Output) -> MinswapOrderDatum {
  expect InlineDatum(raw) = output.datum
  expect datum: MinswapOrderDatum = raw
  datum
}

pub fn locked_value(datum: MinswapOrderDatum) -> assets.Assets {
  assets.from_lovelace(
    datum.order.batcher_fee_lovelace + datum.order.order_deposit_lovelace,
  )
    |> assets.add(datum.offer.policy, datum.offer.name, datum.order.amount_in)
}

fn expected_order(
  source: OutputReference,
  policy: assets.PolicyId,
  name: assets.AssetName,
  current: VaultDatum,
  order: PendingOrder,
  canceller: OrderCanceller,
) -> MinswapOrderDatum {
  let adapter_address = address.from_script(current.policy.adapter_script)
  MinswapOrderDatum {
    source,
    vault_policy: policy,
    thread_name: name,
    policy_version: current.policy_version,
    success_receiver: adapter_address,
    refund_receiver: adapter_address,
    canceller,
    offer: current.policy.oracle.offer,
    ask: current.policy.oracle.ask,
    order,
  }
}

fn approved(current: VaultDatum, policy: assets.PolicyId) -> Bool {
  and {
    current.policy.adapter_script != policy,
    current.policy.order_script != policy,
    current.policy.order_script != current.policy.adapter_script,
    current.policy.order_script != current.policy.oracle.offer.policy,
    current.policy.order_script != current.policy.oracle.ask.policy,
    current.policy.adapter_script != current.policy.oracle.offer.policy,
    current.policy.adapter_script != current.policy.oracle.ask.policy,
  }
}

fn valid_canceller(current: VaultDatum, canceller: OrderCanceller) -> Bool {
  expect VerificationKey(owner_pkh) = current.owner
  when canceller is {
    CancellerOwner(pkh) -> pkh == owner_pkh
    CancellerAdapter(script) -> script == current.policy.adapter_script
    CancellerOther(_) -> False
  }
}

fn safe_outputs(
  tx: Transaction,
  vault: address.Address,
  order_addr: Option<address.Address>,
) -> Bool {
  list.all(
    tx.outputs,
    fn(output) {
      output.address == vault || Some(output.address) == order_addr || when
        output.address.payment_credential
      is {
        VerificationKey(_) ->
          list.any(tx.inputs, fn(i) { i.output.address == output.address })
        _ -> False
      }
    },
  )
}

pub fn submit(
  input: Input,
  current: VaultDatum,
  policy: assets.PolicyId,
  name: assets.AssetName,
  intent: RebalanceIntent,
  vault_settings: VaultSettings,
  tx: Transaction,
) -> Bool {
  expect approved(current, policy)
  let order_script = current.policy.order_script
  let order_address = address.from_script(order_script)
  expect [out] = list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(order_script) },
  )
  expect out.address == order_address && out.reference_script == None
  let datum = read(out)
  let order = datum.order
  and {
    valid_canceller(current, datum.canceller),
    datum == expected_order(
      input.output_reference,
      policy,
      name,
      current,
      order,
      datum.canceller,
    ),
    order.order_id == order_id(input.output_reference, current.nonce),
    order.asset_in == current.policy.oracle.offer,
    order.amount_in == intent.offered_atoms,
    order.expected_min_out == intent.min_out_atoms,
    order.deadline == intent.order_expires_at_ms,
    order.nonce == current.nonce,
    order.oracle_sequence == intent.oracle_sequence,
    order.batcher_fee_lovelace > 0,
    order.batcher_fee_lovelace <= current.policy.max_batcher_fee_lovelace,
    order.batcher_fee_lovelace <= vault_settings.global_max_batcher_fee_lovelace,
    order.order_deposit_lovelace >= 0,
    order.order_deposit_lovelace <= current.policy.max_order_deposit_lovelace,
    out.value == locked_value(datum),
    safe_outputs(tx, input.output.address, Some(order_address)),
    execution.check_with_order(
      input.output_reference,
      policy,
      name,
      intent,
      Some(order),
      vault_settings,
      tx,
    ),
  }
}

pub fn resolve(
  input: Input,
  current: VaultDatum,
  policy: assets.PolicyId,
  name: assets.AssetName,
  cancel: Bool,
  tx: Transaction,
) -> Bool {
  expect approved(current, policy)
  expect PendingRebalance(order) = current.status
  let adapter_script = current.policy.adapter_script
  let order_script = current.policy.order_script
  let adapter_inputs = list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(adapter_script) },
  )
  let order_inputs = list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(order_script) },
  )
  expect
    if cancel {
      (adapter_inputs != [] && order_inputs == []) || (
        order_inputs != [] && adapter_inputs == []
      )
    } else {
      adapter_inputs != [] && order_inputs == []
    }
  expect
    list.all(
      adapter_inputs,
      fn(i) {
        i.output.address == address.from_script(adapter_script) && i.output.reference_script == None
      },
    )
  expect
    list.all(
      order_inputs,
      fn(i) {
        let datum = read(i.output)
        i.output.address == address.from_script(order_script) && i.output.reference_script == None && datum.vault_policy == policy && datum.thread_name == name && datum.order == order
      },
    )
  expect tx.mint == assets.zero
  expect
    list.all(
      tx.inputs,
      fn(i) {
        i.output_reference == input.output_reference || i.output.address.payment_credential == Script(
          adapter_script,
        ) || (
          cancel && i.output.address.payment_credential == Script(order_script)
        ) || when i.output.address.payment_credential is {
          VerificationKey(_) ->
            assets.restricted_to(i.output.value, [policy]) == assets.zero
          _ -> False
        }
      },
    )
  let vault_address = input.output.address
  expect [out] = list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(policy) },
  )
  expect out.address == vault_address && out.reference_script == None
  expect safe_outputs(tx, vault_address, None)
  expect
    list.all(
      tx.outputs,
      fn(o) {
        o.address == vault_address || assets.restricted_to(o.value, [policy]) == assets.zero
      },
    )
  expect InlineDatum(raw) = out.datum
  expect next: VaultDatum = raw
  expect
    next == VaultDatum { ..current, status: Idle, nonce: current.nonce + 1 }
  expect Some((start, end)) = accounting.finite_window(
    tx.validity_range,
    current.policy.max_validity_ms,
  )
  let deposit = assets.add(
    input.output.value,
    #"",
    #"",
    order.order_deposit_lovelace,
  )
  if cancel {
    expect VerificationKey(owner_pkh) = current.owner
    (list.has(tx.extra_signatories, owner_pkh) || start >= order.deadline) && out.value == assets.add(
      deposit,
      order.asset_in.policy,
      order.asset_in.name,
      order.amount_in,
    )
  } else {
    let ask = current.policy.oracle.ask
    let received = assets.quantity_of(out.value, ask.policy, ask.name) - assets.quantity_of(
      deposit,
      ask.policy,
      ask.name,
    )
    end <= order.deadline && received >= order.expected_min_out && out.value == assets.add(
      deposit,
      ask.policy,
      ask.name,
      received,
    )
  }
}
