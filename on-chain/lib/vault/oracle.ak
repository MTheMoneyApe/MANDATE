use aiken/builtin
use aiken/collection/list
use aiken/math
use cardano/address.{VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use vault/accounting
use vault/model.{AssetId, FeedDatum, OracleDatum, VaultPolicy}
use vault/settings.{OracleRegistryEntry, VaultSettings}

pub const feed_name: AssetName = "MANDATE_ORACLE_V1"

pub fn is_ada(asset: AssetId) -> Bool {
  asset.policy == #"" && asset.name == #""
}

fn valid_asset(asset: AssetId, decimals: Int) -> Bool {
  if is_ada(asset) {
    decimals == 6
  } else {
    builtin.length_of_bytearray(asset.policy) == 28 && builtin.length_of_bytearray(
      asset.name,
    ) <= 32 && decimals >= 0 && decimals <= 18
  }
}

pub fn valid_observation(price: OracleDatum) -> Bool {
  let cap = 1_000_000_000_000_000_000
  and {
    price.version == 1,
    valid_asset(price.offer, price.offer_decimals),
    valid_asset(price.ask, price.ask_decimals),
    is_ada(price.offer) != is_ada(price.ask),
    price.observed_at_ms >= 0 && price.sequence >= 0,
    price.numerator > 0 && price.numerator <= cap,
    price.denominator > 0 && price.denominator <= cap,
    math.gcd(price.numerator, price.denominator) == 1,
  }
}

pub fn fresh_price(
  policy: VaultPolicy,
  vault_settings: VaultSettings,
  oracle_ref: OutputReference,
  sequence: Int,
  tx: Transaction,
) -> OracleDatum {
  let config = policy.oracle
  let currency = config.policy
  expect VerificationKey(publisher) = config.updater
  expect currency == config.script && config.name == feed_name
  let expected_entry =
    OracleRegistryEntry {
      policy: config.policy,
      name: config.name,
      script: config.script,
      updater: config.updater,
    }
  expect list.has(vault_settings.authorized_oracles, expected_entry)
  expect [reference] = list.filter(
    tx.reference_inputs,
    fn(input) {
      assets.quantity_of(input.output.value, currency, config.name) != 0
    },
  )
  expect reference.output_reference == oracle_ref
  expect reference.output.address == address.from_script(config.script)
  expect reference.output.reference_script == None
  expect feed_value(reference.output.value, currency)
  expect InlineDatum(raw) = reference.output.datum
  expect feed: FeedDatum = raw
  let price = feed.observation
  expect feed.updater == publisher && valid_observation(price)
  expect
    price.offer == config.offer && price.ask == config.ask && price.offer_decimals == config.offer_decimals && price.ask_decimals == config.ask_decimals
  expect price.sequence == sequence
  expect Some((start, end)) = accounting.finite_window(
    tx.validity_range,
    policy.max_validity_ms,
  )
  expect
    price.observed_at_ms <= start && end - 1 - price.observed_at_ms <= policy.max_oracle_age_ms
  price
}

/// Convert offer atoms to ask atoms with one conservative rounding operation.
pub fn ceil_quote(
  offer_atoms: Int,
  price: OracleDatum,
  slippage_bps: Int,
) -> Int {
  expect offer_atoms > 0 && valid_observation(price)
  expect slippage_bps >= 0 && slippage_bps < 10_000
  let numerator = offer_atoms * price.numerator * math.pow(
    10,
    price.ask_decimals,
  ) * ( 10_000 - slippage_bps )
  let denominator = price.denominator * math.pow(10, price.offer_decimals) * 10_000
  ( numerator + denominator - 1 ) / denominator
}

pub fn offer_capital_lovelace(value: assets.Assets, price: OracleDatum) -> Int {
  // At this checkpoint the bases of the relative limit are the offered
  // inventory only. For token sells, use a conservative floor of its ADA value.
  let inventory = assets.quantity_of(
    value,
    price.offer.policy,
    price.offer.name,
  )
  if is_ada(price.offer) {
    inventory
  } else {
    inventory * price.numerator * math.pow(10, price.ask_decimals) / (
      price.denominator * math.pow(10, price.offer_decimals)
    )
  }
}

pub fn feed_value(value: assets.Assets, currency: PolicyId) -> Bool {
  value == assets.add(
    assets.from_lovelace(assets.lovelace_of(value)),
    currency,
    feed_name,
    1,
  )
}
