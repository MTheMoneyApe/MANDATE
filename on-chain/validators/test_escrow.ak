//// Test adapter, not an external DEX. Authentication is mutual with Vault.

use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{InlineDatum, Mint, OutputReference, Spend, Transaction}
use vault/escrow
use vault/model.{
  CancelRebalance, EscrowAction, EscrowDatum, OpenOrder, ResolveOrder,
  SettleRebalance, SubmitRebalance, VaultAction,
}

fn matches(
  order: EscrowDatum,
  source: OutputReference,
  tx: Transaction,
  opening: Bool,
) -> Bool {
  expect Some(vault_input) = transaction.find_input(tx.inputs, source)
  expect vault_input.output.address == order.receiver
  expect order.receiver == address.from_script(order.vault_policy)
  expect
    assets.quantity_of(
      vault_input.output.value,
      order.vault_policy,
      order.thread_name,
    ) == 1
  expect Some(raw) = pairs.get_first(tx.redeemers, Spend(source))
  expect action: VaultAction = raw
  if opening {
    when action is {
      SubmitRebalance(_) -> True
      _ -> False
    }
  } else {
    action == SettleRebalance || action == CancelRebalance
  }
}

validator test_escrow {
  mint(action: EscrowAction, policy: assets.PolicyId, tx: Transaction) {
    let own = address.from_script(policy)
    when action is {
      OpenOrder -> {
        expect [out] = list.filter(
          tx.outputs,
          fn(output) { output.address == own },
        )
        let order = escrow.read(out)
        let marker = escrow.marker_name(
          order.source,
          order.order.submitted_nonce,
        )
        and {
          order.order.marker_name == marker,
          tx.mint == assets.from_asset(policy, marker, 1),
          matches(order, order.source, tx, True),
        }
      }
      ResolveOrder -> {
        expect [input] = list.filter(
          tx.inputs,
          fn(input) { input.output.address == own },
        )
        let order = escrow.read(input.output)
        tx.mint == assets.from_asset(policy, order.order.marker_name, -1)
      }
    }
  }

  spend(
    datum: Option<EscrowDatum>,
    action: EscrowAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect ResolveOrder = action
    expect Some(order) = datum
    expect Some(input) = transaction.find_input(tx.inputs, own_ref)
    expect Script(currency) = input.output.address.payment_credential
    expect InlineDatum(raw) = input.output.datum
    let expected: Data = order
    expect raw == expected
    expect tx.mint == assets.from_asset(currency, order.order.marker_name, -1)
    expect Some(burn) = pairs.get_first(tx.redeemers, Mint(currency))
    let resolve: Data = ResolveOrder
    expect burn == resolve
    expect [vault] = list.filter(
      tx.inputs,
      fn(i) { i.output.address == order.receiver },
    )
    matches(order, vault.output_reference, tx, False)
  }

  else(_) {
    fail
  }
}
