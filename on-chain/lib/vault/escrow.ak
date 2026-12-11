//// Controlled P0 test adapter. Network fees are funded outside the vault.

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
  EscrowDatum, Idle, PendingOrder, PendingRebalance, RebalanceIntent, VaultDatum,
}

type MarkerIdentity {
  domain: ByteArray,
  source: OutputReference,
  nonce: Int,
}

pub fn marker_name(source: OutputReference, nonce: Int) -> assets.AssetName {
  blake2b_256(
    builtin.serialise_data(
      MarkerIdentity { domain: "MANDATE_ORDER_V1", source, nonce },
    ),
  )
}

pub fn read(output: Output) -> EscrowDatum {
  expect InlineDatum(raw) = output.datum
  expect datum: EscrowDatum = raw
  datum
}

pub fn locked_value(
  currency: assets.PolicyId,
  escrow: EscrowDatum,
) -> assets.Assets {
  assets.from_lovelace(escrow.order.order_deposit_lovelace)
    |> assets.add(
        escrow.offer.policy,
        escrow.offer.name,
        escrow.order.offered_atoms,
      )
    |> assets.add(currency, escrow.order.marker_name, 1)
}

fn expected_order(
  source: OutputReference,
  policy: assets.PolicyId,
  name: assets.AssetName,
  current: VaultDatum,
  order: PendingOrder,
) -> EscrowDatum {
  EscrowDatum {
    source,
    vault_policy: policy,
    thread_name: name,
    policy_version: current.policy_version,
    receiver: address.from_script(policy),
    canceller: current.owner,
    offer: current.policy.oracle.offer,
    ask: current.policy.oracle.ask,
    order,
  }
}

fn approved(current: VaultDatum, policy: assets.PolicyId) -> Bool {
  current.policy.adapter_script == current.policy.order_marker_policy && current.policy.adapter_script != policy && current.policy.adapter_script != current.policy.oracle.offer.policy && current.policy.adapter_script != current.policy.oracle.ask.policy
}

fn safe_outputs(
  tx: Transaction,
  vault: address.Address,
  escrow: Option<address.Address>,
) -> Bool {
  list.all(
    tx.outputs,
    fn(output) {
      output.address == vault || Some(output.address) == escrow || when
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
  tx: Transaction,
) -> Bool {
  expect approved(current, policy)
  let currency = current.policy.adapter_script
  let escrow_address = address.from_script(currency)
  expect [out] = list.filter(
    tx.outputs,
    fn(o) { o.address.payment_credential == Script(currency) },
  )
  expect out.address == escrow_address && out.reference_script == None
  let datum = read(out)
  let order = datum.order
  and {
    datum == expected_order(
      input.output_reference,
      policy,
      name,
      current,
      order,
    ),
    order.marker_name == marker_name(input.output_reference, current.nonce),
    order.submitted_nonce == current.nonce,
    order.offered_atoms == intent.offered_atoms,
    order.min_out_atoms == intent.min_out_atoms,
    order.oracle_sequence == intent.oracle_sequence,
    order.expires_at_ms == intent.order_expires_at_ms,
    order.batcher_fee_lovelace == 0,
    order.order_deposit_lovelace >= 0,
    order.order_deposit_lovelace <= current.policy.max_order_deposit_lovelace,
    out.value == locked_value(currency, datum),
    safe_outputs(tx, input.output.address, Some(escrow_address)),
    execution.check_with_order(
      input.output_reference,
      policy,
      name,
      intent,
      Some(order),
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
  let currency = current.policy.adapter_script
  expect [escrow_input] = list.filter(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(currency) },
  )
  let escrow = read(escrow_input.output)
  expect escrow_input.output.address == address.from_script(currency)
  expect escrow_input.output.reference_script == None
  // Revocation and local recovery advance policy_version and nonce. The
  // committed order, pair, adapter and authorities stay immutable while open.
  let expected = expected_order(escrow.source, policy, name, current, order)
  expect
    escrow == EscrowDatum { ..expected, policy_version: escrow.policy_version }
  expect escrow.policy_version <= current.policy_version
  expect order.marker_name == marker_name(escrow.source, order.submitted_nonce)
  expect escrow_input.output.value == locked_value(currency, escrow)
  expect tx.mint == assets.from_asset(currency, order.marker_name, -1)
  expect
    list.all(
      tx.inputs,
      fn(i) {
        i.output_reference == input.output_reference || i.output_reference == escrow_input.output_reference || when
          i.output.address.payment_credential
        is {
          VerificationKey(_) ->
            assets.restricted_to(i.output.value, [currency, policy]) == assets.zero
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
        assets.restricted_to(o.value, [currency]) == assets.zero && (
          o.address == vault_address || assets.restricted_to(o.value, [policy]) == assets.zero
        )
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
    expect VerificationKey(owner) = current.owner
    start >= order.expires_at_ms && list.has(tx.extra_signatories, owner) && out.value == assets.add(
      deposit,
      escrow.offer.policy,
      escrow.offer.name,
      order.offered_atoms,
    )
  } else {
    let received = assets.quantity_of(
      out.value,
      escrow.ask.policy,
      escrow.ask.name,
    ) - assets.quantity_of(deposit, escrow.ask.policy, escrow.ask.name)
    end <= order.expires_at_ms && received >= order.min_out_atoms && out.value == assets.add(
      deposit,
      escrow.ask.policy,
      escrow.ask.name,
      received,
    )
  }
}
