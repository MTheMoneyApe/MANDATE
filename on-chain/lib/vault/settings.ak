use aiken/crypto.{ScriptHash}
use cardano/address.{Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

pub type OracleRegistryEntry {
  policy: PolicyId,
  name: AssetName,
  script: ScriptHash,
  updater: Credential,
}

pub type VaultSettings {
  pause_protocol: Bool,
  global_max_batcher_fee_lovelace: Int,
  authorized_oracles: List<OracleRegistryEntry>,
}

pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> VaultSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: VaultSettings = datum.current
  expect settings.global_max_batcher_fee_lovelace >= 0
  settings
}
