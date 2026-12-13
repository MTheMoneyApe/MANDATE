//// Minswap V2 Settlement Adapter bound to a specific Vault Thread NFT.
//// Ensures adapter UTxOs can only be spent alongside the VaultValidator's
//// SettleRebalance or CancelRebalance, with zero value remaining at the adapter.

use aiken/collection/list
use aiken/collection/pairs
use cardano/address.{Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Spend, Transaction}
use vault/model.{CancelRebalance, SettleRebalance, VaultAction}

pub type AdapterAction {
  SettleOrder
  CancelOrder
}

validator minswap_v2_adapter(vault_policy: PolicyId, thread_name: AssetName) {
  spend(
    _datum: Option<Data>,
    action: AdapterAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
    let own_address = own_input.output.address
    expect Script(_) = own_address.payment_credential
    let vault_address = address.from_script(vault_policy)
    expect [vault_input] = list.filter(
      tx.inputs,
      fn(i) {
        i.output.address == vault_address && assets.quantity_of(
          i.output.value,
          vault_policy,
          thread_name,
        ) == 1
      },
    )
    expect Some(raw) = pairs.get_first(
      tx.redeemers,
      Spend(vault_input.output_reference),
    )
    expect vault_action: VaultAction = raw
    let valid_vault_action = when action is {
      SettleOrder -> vault_action == SettleRebalance
      CancelOrder -> vault_action == CancelRebalance
    }
    let no_adapter_outputs = list.all(
      tx.outputs,
      fn(o) { o.address.payment_credential != own_address.payment_credential },
    )
    valid_vault_action && no_adapter_outputs
  }

  else(_) {
    fail
  }
}
