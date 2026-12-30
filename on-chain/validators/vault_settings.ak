//// Deployable VaultSettings validator for MANDATE protocol governance.
//// Mints a one-shot settings NFT (`MANDATE_SETTINGS_V1`) and enforces admin-signed
//// updates preserving the NFT and validating `VaultSettings` invariants.
//// Stores `contracts_library/settings/types.SettingsDatum` so `vault/settings.read`
//// works seamlessly with this validator.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use contracts_library/settings/types.{SettingsDatum}
use vault/settings.{VaultSettings}

pub type SettingsMintAction {
  InitSettings
}

pub type SettingsSpendAction {
  UpdateSettings
}

validator vault_settings(seed: OutputReference, admin: VerificationKeyHash) {
  mint(action: SettingsMintAction, policy: PolicyId, tx: Transaction) {
    let InitSettings = action
    expect list.has(tx.extra_signatories, admin)
    expect Some(_) = transaction.find_input(tx.inputs, seed)
    expect
      tx.mint == assets.from_asset(policy, settings.settings_token_name, 1)
    expect [out] = list.filter(
      tx.outputs,
      fn(o) { o.address.payment_credential == Script(policy) },
    )
    expect
      out.address == address.from_script(policy) && out.reference_script == None
    expect
      assets.has_nft_strict(out.value, policy, settings.settings_token_name)
    expect InlineDatum(raw) = out.datum
    expect sd: SettingsDatum = raw
    expect vs: VaultSettings = sd.current
    sd.next == None && sd.next_apply == None && settings.valid(vs)
  }

  spend(
    datum: Option<SettingsDatum>,
    action: SettingsSpendAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    let UpdateSettings = action
    expect list.has(tx.extra_signatories, admin)
    expect tx.mint == assets.zero
    expect Some(own_input) = transaction.find_input(tx.inputs, own_ref)
    expect Script(policy) = own_input.output.address.payment_credential
    expect
      assets.has_nft_strict(
        own_input.output.value,
        policy,
        settings.settings_token_name,
      )
    expect Some(old_datum) = datum
    expect InlineDatum(old_raw) = own_input.output.datum
    expect old_inline: SettingsDatum = old_raw
    expect old_datum == old_inline
    expect [out] = list.filter(
      tx.outputs,
      fn(o) { o.address.payment_credential == Script(policy) },
    )
    expect
      out.address == own_input.output.address && out.reference_script == None
    expect
      assets.has_nft_strict(out.value, policy, settings.settings_token_name)
    expect
      assets.lovelace_of(out.value) >= assets.lovelace_of(
        own_input.output.value,
      )
    expect InlineDatum(next_raw) = out.datum
    expect next_sd: SettingsDatum = next_raw
    expect next_vs: VaultSettings = next_sd.current
    next_sd.next == None && next_sd.next_apply == None && settings.valid(
      next_vs,
    )
  }

  else(_) {
    fail
  }
}
