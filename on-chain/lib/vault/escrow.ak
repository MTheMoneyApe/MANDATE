//// Minswap V2 order submission and settlement/cancellation adapter checks.
//// Network fees are funded outside the vault.

use aiken/builtin
use aiken/collection/list
use aiken/crypto.{ScriptHash, blake2b_256}
use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use vault/accounting
use vault/execution
use vault/model.{
  AuthorizationMethod, Idle, MinswapOrderDatum, PendingOrder, PendingRebalance,
  RebalanceIntent, Signature, SpecificAmount, SpendScript, SwapExactIn,
  VaultDatum,
}
use vault/oracle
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

pub fn locked_value(order: PendingOrder) -> assets.Assets {
  assets.from_lovelace(
    order.batcher_fee_lovelace + order.order_deposit_lovelace,
  )
    |> assets.add(order.asset_in.policy, order.asset_in.name, order.amount_in)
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

fn valid_canceller(
  current: VaultDatum,
  canceller: AuthorizationMethod,
) -> Bool {
  expect VerificationKey(owner_pkh) = current.owner
  when canceller is {
    Signature(pkh) -> pkh == owner_pkh
    SpendScript(script) -> script == current.policy.adapter_script
    _ -> False
  }
}

fn safe_outputs(
  tx: Transaction,
  vault: address.Address,
  order_script: Option<ScriptHash>,
) -> Bool {
  list.all(
    tx.outputs,
    fn(output) {
      output.address == vault || when order_script is {
        Some(script) -> output.address.payment_credential == Script(script)
        None -> False
      } || when output.address.payment_credential is {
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
  let adapter_script = current.policy.adapter_script
  expect list.has(vault_settings.authorized_order_scripts, order_script)
  expect list.has(vault_settings.authorized_adapter_scripts, adapter_script)
  expect [continuation] = list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(policy) },
  )
  expect InlineDatum(next_raw) = continuation.datum
  expect next: VaultDatum = next_raw
  expect PendingRebalance(order) = next.status
  expect [out] = list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(order_script) },
  )
  expect out.reference_script == None
  let datum = read(out)
  expect SwapExactIn {
    a_to_b_direction,
    swap_amount: SpecificAmount(step_amount_in),
    minimum_receive,
    ..
  } = datum.step
  let expiry_ok = when datum.expiry_setting_opt is {
    None -> True
    Some((expired_time, max_tip)) ->
      expired_time == order.deadline && max_tip >= 0 && max_tip <= order.batcher_fee_lovelace
  }
  and {
    valid_canceller(current, datum.canceller),
    datum.success_receiver.payment_credential == Script(adapter_script),
    datum.refund_receiver.payment_credential == Script(adapter_script),
    builtin.length_of_bytearray(datum.lp_asset.policy) == 28,
    builtin.length_of_bytearray(datum.lp_asset.name) <= 32,
    a_to_b_direction == oracle.is_ada(current.policy.oracle.offer),
    step_amount_in == intent.offered_atoms,
    minimum_receive == intent.min_out_atoms,
    datum.max_batcher_fee == order.batcher_fee_lovelace,
    expiry_ok,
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
    out.value == locked_value(order),
    safe_outputs(tx, input.output.address, Some(order_script)),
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
  _name: assets.AssetName,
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
      fn(i) { i.output.reference_script == None },
    )
  expect
    list.all(
      order_inputs,
      fn(i) {
        let datum = read(i.output)
        expect SwapExactIn {
          a_to_b_direction,
          swap_amount: SpecificAmount(step_amount_in),
          minimum_receive,
          ..
        } = datum.step
        and {
          i.output.reference_script == None,
          datum.success_receiver.payment_credential == Script(adapter_script),
          datum.refund_receiver.payment_credential == Script(adapter_script),
          datum.max_batcher_fee == order.batcher_fee_lovelace,
          a_to_b_direction == oracle.is_ada(order.asset_in),
          step_amount_in == order.amount_in,
          minimum_receive == order.expected_min_out,
        }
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
  expect Some((start, _end)) = accounting.finite_window(
    tx.validity_range,
    current.policy.max_validity_ms,
  )
  let adapter_lovelace = list.foldl(
    adapter_inputs,
    0,
    fn(i, acc) { acc + assets.lovelace_of(i.output.value) },
  )
  let returned_lovelace =
    assets.lovelace_of(out.value) - assets.lovelace_of(input.output.value)
  if cancel {
    expect VerificationKey(owner_pkh) = current.owner
    let authorized =
      list.has(tx.extra_signatories, owner_pkh) || start >= order.deadline
    let adapter_lovelace_ok =
      adapter_inputs == [] || returned_lovelace >= adapter_lovelace
    if oracle.is_ada(order.asset_in) {
      authorized && adapter_lovelace_ok && returned_lovelace >= order.order_deposit_lovelace + order.amount_in && out.value == assets.add(
        input.output.value,
        #"",
        #"",
        returned_lovelace,
      )
    } else {
      authorized && adapter_lovelace_ok && returned_lovelace >= order.order_deposit_lovelace && out.value == (
        input.output.value
          |> assets.add(#"", #"", returned_lovelace)
          |> assets.add(
            order.asset_in.policy,
            order.asset_in.name,
            order.amount_in,
          )
      )
    }
  } else {
    let ask = current.policy.oracle.ask
    if oracle.is_ada(ask) {
      let received = returned_lovelace - order.order_deposit_lovelace
      returned_lovelace >= adapter_lovelace && received >= order.expected_min_out && out.value == assets.add(
        input.output.value,
        #"",
        #"",
        returned_lovelace,
      )
    } else {
      let adapter_ask = list.foldl(
        adapter_inputs,
        0,
        fn(i, acc) {
          acc + assets.quantity_of(i.output.value, ask.policy, ask.name)
        },
      )
      let received = assets.quantity_of(out.value, ask.policy, ask.name) - assets.quantity_of(
        input.output.value,
        ask.policy,
        ask.name,
      )
      returned_lovelace >= order.order_deposit_lovelace && returned_lovelace >= adapter_lovelace && received >= order.expected_min_out && received >= adapter_ask && out.value == (
        input.output.value
          |> assets.add(#"", #"", returned_lovelace)
          |> assets.add(ask.policy, ask.name, received)
      )
    }
  }
}
