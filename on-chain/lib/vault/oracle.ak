use aiken/builtin
use aiken/collection/list
use aiken/collection/pairs
use aiken/math
use cardano/address.{Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use vault/accounting
use vault/model.{
  AssetId, Charli3FeedV1, FeedDatum, MandateFeedV1, OracleDatum, VaultPolicy,
}
use vault/settings.{VaultSettings}

pub const feed_name: AssetName = "MANDATE_ORACLE_V1"

pub const charli3_price_scale: Int = 1_000_000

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

/// Parse Charli3 OracleFeed datum:
/// - Direct: `Constr(0, [Map { 0: price_raw, 1: created_ms, 2: expiry_ms }])`
/// - Wrapped (Preprod legacy/ODV SharedData): `Constr(0, [Constr(2, [Map { 0: price_raw, 1: created_ms, 2: expiry_ms }])])`
pub fn parse_charli3_price_map(raw: Data) -> (Int, Int, Int) {
  let Pair(tag, fields) = builtin.un_constr_data(raw)
  expect tag == 0
  expect [first, ..] = fields
  let kind = builtin.choose_data(first, 0, 1, 2, 3, 4)
  let price_map: Pairs<Int, Int> =
    if kind == 1 {
      expect m: Pairs<Int, Int> = first
      m
    } else if kind == 0 {
      let Pair(inner_tag, inner_fields) = builtin.un_constr_data(first)
      expect inner_tag == 2
      expect [raw_map, ..] = inner_fields
      expect m: Pairs<Int, Int> = raw_map
      m
    } else {
      fail
    }
  expect Some(price_raw) = pairs.get_first(price_map, 0)
  expect Some(created_ms) = pairs.get_first(price_map, 1)
  expect Some(expiry_ms) = pairs.get_first(price_map, 2)
  (price_raw, created_ms, expiry_ms)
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
  expect Some(entry) =
    list.find(
      vault_settings.authorized_oracles,
      fn(e) {
        e.policy == config.policy && e.name == config.name && e.script == config.script && e.updater == config.updater
      },
    )
  expect [reference] = list.filter(
    tx.reference_inputs,
    fn(input) {
      assets.quantity_of(input.output.value, currency, config.name) != 0
    },
  )
  expect reference.output_reference == oracle_ref
  expect reference.output.address.payment_credential == Script(config.script)
  expect reference.output.reference_script == None
  expect Some((start, end)) = accounting.finite_window(
    tx.validity_range,
    policy.max_validity_ms,
  )
  when entry.format is {
    MandateFeedV1 -> {
      expect VerificationKey(publisher) = config.updater
      expect currency == config.script && config.name == feed_name
      expect feed_value(reference.output.value, currency)
      expect InlineDatum(raw) = reference.output.datum
      expect feed: FeedDatum = raw
      let price = feed.observation
      expect feed.updater == publisher && valid_observation(price)
      expect
        price.offer == config.offer && price.ask == config.ask && price.offer_decimals == config.offer_decimals && price.ask_decimals == config.ask_decimals
      expect price.sequence == sequence
      expect
        price.observed_at_ms <= start && end - 1 - price.observed_at_ms <= policy.max_oracle_age_ms
      price
    }
    Charli3FeedV1 -> {
      expect assets.quantity_of(reference.output.value, currency, config.name) == 1
      expect InlineDatum(raw) = reference.output.datum
      let (price_raw, created_ms, expiry_ms) = parse_charli3_price_map(raw)
      expect price_raw > 0 && price_raw <= 1_000_000_000_000_000_000
      expect created_ms >= 0
      expect
        created_ms <= start && end <= expiry_ms && end - 1 - created_ms <= policy.max_oracle_age_ms
      expect sequence == created_ms
      let divisor = math.gcd(price_raw, charli3_price_scale)
      let price = OracleDatum {
        version: 1,
        offer: config.offer,
        ask: config.ask,
        offer_decimals: config.offer_decimals,
        ask_decimals: config.ask_decimals,
        numerator: price_raw / divisor,
        denominator: charli3_price_scale / divisor,
        observed_at_ms: created_ms,
        sequence: created_ms,
      }
      expect valid_observation(price)
      price
    }
  }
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
