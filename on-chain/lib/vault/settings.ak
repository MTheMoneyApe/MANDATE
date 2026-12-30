use aiken/builtin
use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}
use vault/model.{Charli3FeedV1, MandateFeedV1, OracleFormat}

pub const settings_token_name: AssetName = "MANDATE_SETTINGS_V1"

pub const mandate_oracle_name: AssetName = "MANDATE_ORACLE_V1"

pub type OracleRegistryEntry {
  policy: PolicyId,
  name: AssetName,
  script: ScriptHash,
  updater: Credential,
  format: OracleFormat,
}

pub type VaultSettings {
  pause_protocol: Bool,
  global_max_batcher_fee_lovelace: Int,
  authorized_oracles: List<OracleRegistryEntry>,
  authorized_order_scripts: List<ScriptHash>,
  authorized_adapter_scripts: List<ScriptHash>,
}

pub fn valid_oracle_entry(entry: OracleRegistryEntry) -> Bool {
  let updater_ok = when entry.format is {
    MandateFeedV1 ->
      when entry.updater is {
        VerificationKey(hash) ->
          builtin.length_of_bytearray(hash) == 28 && entry.policy == entry.script && entry.name == mandate_oracle_name
        Script(_) -> False
      }
    Charli3FeedV1 ->
      when entry.updater is {
        VerificationKey(hash) -> builtin.length_of_bytearray(hash) == 28
        Script(hash) -> builtin.length_of_bytearray(hash) == 28
      }
  }
  and {
    builtin.length_of_bytearray(entry.policy) == 28,
    builtin.length_of_bytearray(entry.name) <= 32,
    builtin.length_of_bytearray(entry.script) == 28,
    updater_ok,
  }
}

pub fn valid(settings: VaultSettings) -> Bool {
  and {
    settings.global_max_batcher_fee_lovelace >= 0,
    list.all(settings.authorized_oracles, valid_oracle_entry),
    list.all(
      settings.authorized_order_scripts,
      fn(sh) { builtin.length_of_bytearray(sh) == 28 },
    ),
    list.all(
      settings.authorized_adapter_scripts,
      fn(sh) { builtin.length_of_bytearray(sh) == 28 },
    ),
  }
}

pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> VaultSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: VaultSettings = datum.current
  expect valid(settings)
  settings
}
