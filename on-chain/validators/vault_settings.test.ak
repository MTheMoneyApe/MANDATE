use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum}
use vault/model.{Charli3FeedV1, MandateFeedV1}
use vault/settings.{OracleRegistryEntry, VaultSettings}
use vault_settings.{InitSettings, UpdateSettings}

const admin_pkh = #"11111111111111111111111111111111111111111111111111111111"

const stranger_pkh = #"22222222222222222222222222222222222222222222222222222222"

const settings_policy =
  #"77777777777777777777777777777777777777777777777777777777"

const oracle_script =
  #"33333333333333333333333333333333333333333333333333333333"

const charli3_policy =
  #"1116903479e7320b8e4592207aaebf627898267fcd80e2d9646cbf07"

const charli3_script =
  #"44444444444444444444444444444444444444444444444444444444"

const order_script =
  #"88888888888888888888888888888888888888888888888888888888"

const adapter_script =
  #"66666666666666666666666666666666666666666666666666666666"

const tx_id =
  #"5555555555555555555555555555555555555555555555555555555555555555"

const seed_ref = OutputReference { transaction_id: tx_id, output_index: 0 }

const own_ref = OutputReference { transaction_id: tx_id, output_index: 1 }

fn sample_settings() -> VaultSettings {
  VaultSettings {
    pause_protocol: False,
    global_max_batcher_fee_lovelace: 2_000_000,
    authorized_oracles: [
      OracleRegistryEntry {
        policy: oracle_script,
        name: settings.mandate_oracle_name,
        script: oracle_script,
        updater: VerificationKey(admin_pkh),
        format: MandateFeedV1,
      },
      OracleRegistryEntry {
        policy: charli3_policy,
        name: "OracleFeed",
        script: charli3_script,
        updater: Script(charli3_script),
        format: Charli3FeedV1,
      },
    ],
    authorized_order_scripts: [order_script],
    authorized_adapter_scripts: [adapter_script],
  }
}

fn wrap_datum(vs: VaultSettings) -> SettingsDatum {
  let raw: Data = vs
  SettingsDatum { current: raw, next: None, next_apply: None }
}

fn settings_utxo(vs: VaultSettings, lovelace: Int) -> Output {
  Output {
    address: address.from_script(settings_policy),
    value: assets.from_lovelace(lovelace)
      |> assets.add(settings_policy, settings.settings_token_name, 1),
    datum: InlineDatum(wrap_datum(vs)),
    reference_script: None,
  }
}

fn init_tx(vs: VaultSettings) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: seed_ref,
        output: Output {
          address: address.from_verification_key(admin_pkh),
          value: assets.from_lovelace(5_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [settings_utxo(vs, 2_000_000)],
    mint: assets.from_asset(settings_policy, settings.settings_token_name, 1),
    extra_signatories: [admin_pkh],
  }
}

fn update_tx(old_vs: VaultSettings, next_vs: VaultSettings) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: own_ref,
        output: settings_utxo(old_vs, 2_000_000),
      },
    ],
    outputs: [settings_utxo(next_vs, 2_000_000)],
    mint: assets.zero,
    extra_signatories: [admin_pkh],
  }
}

test settings_init_happy_path() {
  let vs = sample_settings()
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    init_tx(vs),
  )
}

test settings_init_rejects_missing_admin_signature() fail {
  let vs = sample_settings()
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    Transaction { ..init_tx(vs), extra_signatories: [stranger_pkh] },
  )
}

test settings_init_rejects_missing_seed() fail {
  let vs = sample_settings()
  let tx = init_tx(vs)
  expect [in0] = tx.inputs
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    Transaction { ..tx, inputs: [Input { ..in0, output_reference: own_ref }] },
  )
}

test settings_init_rejects_negative_batcher_fee() fail {
  let bad = VaultSettings {
    ..sample_settings(),
    global_max_batcher_fee_lovelace: -1,
  }
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    init_tx(bad),
  )
}

test settings_init_rejects_invalid_order_script_hash_length() fail {
  let bad = VaultSettings {
    ..sample_settings(),
    authorized_order_scripts: [#"deadbeef"],
  }
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    init_tx(bad),
  )
}

test settings_init_rejects_invalid_adapter_script_hash_length() fail {
  let bad = VaultSettings {
    ..sample_settings(),
    authorized_adapter_scripts: [#"deadbeef"],
  }
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    init_tx(bad),
  )
}

test settings_init_rejects_mandate_oracle_with_script_updater() fail {
  let bad = VaultSettings {
    ..sample_settings(),
    authorized_oracles: [
      OracleRegistryEntry {
        policy: oracle_script,
        name: settings.mandate_oracle_name,
        script: oracle_script,
        updater: Script(oracle_script),
        format: MandateFeedV1,
      },
    ],
  }
  vault_settings.vault_settings.mint(
    seed_ref,
    admin_pkh,
    InitSettings,
    settings_policy,
    init_tx(bad),
  )
}

test settings_update_happy_path() {
  let old_vs = sample_settings()
  let next_vs = VaultSettings {
    ..old_vs,
    pause_protocol: True,
    global_max_batcher_fee_lovelace: 2_500_000,
  }
  vault_settings.vault_settings.spend(
    seed_ref,
    admin_pkh,
    Some(wrap_datum(old_vs)),
    UpdateSettings,
    own_ref,
    update_tx(old_vs, next_vs),
  )
}

test settings_update_rejects_non_admin() fail {
  let old_vs = sample_settings()
  let next_vs = VaultSettings { ..old_vs, pause_protocol: True }
  vault_settings.vault_settings.spend(
    seed_ref,
    admin_pkh,
    Some(wrap_datum(old_vs)),
    UpdateSettings,
    own_ref,
    Transaction { ..update_tx(old_vs, next_vs), extra_signatories: [stranger_pkh] },
  )
}

test settings_update_rejects_dropped_nft() fail {
  let old_vs = sample_settings()
  let next_vs = VaultSettings { ..old_vs, pause_protocol: True }
  let tx = update_tx(old_vs, next_vs)
  expect [out] = tx.outputs
  let stripped = Output { ..out, value: assets.from_lovelace(2_000_000) }
  vault_settings.vault_settings.spend(
    seed_ref,
    admin_pkh,
    Some(wrap_datum(old_vs)),
    UpdateSettings,
    own_ref,
    Transaction { ..tx, outputs: [stripped] },
  )
}

test settings_update_rejects_lower_lovelace() fail {
  let old_vs = sample_settings()
  let next_vs = VaultSettings { ..old_vs, pause_protocol: True }
  let tx = update_tx(old_vs, next_vs)
  vault_settings.vault_settings.spend(
    seed_ref,
    admin_pkh,
    Some(wrap_datum(old_vs)),
    UpdateSettings,
    own_ref,
    Transaction { ..tx, outputs: [settings_utxo(next_vs, 1_999_999)] },
  )
}
