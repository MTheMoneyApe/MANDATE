//// Pure predicates for boundary checks. They assume their inputs come from
//// independently authenticated datums, witnesses and ledger validity bounds.

use aiken/math

pub fn minimum_out(
  offered_atoms: Int,
  numerator: Int,
  denominator: Int,
  offer_decimals: Int,
  ask_decimals: Int,
  slippage_bps: Int,
) -> Option<Int> {
  let max_price_component = 1_000_000_000_000_000_000
  let price_in_range = numerator > 0 && numerator <= max_price_component && denominator > 0 && denominator <= max_price_component
  let decimals_in_range = offer_decimals >= 0 && offer_decimals <= 18 && ask_decimals >= 0 && ask_decimals <= 18
  if offered_atoms <= 0 || !price_in_range || !decimals_in_range || slippage_bps < 0 || slippage_bps >= 10_000 || math.gcd(
    numerator,
    denominator,
  ) != 1 {
    None
  } else {
    let n = offered_atoms * numerator * math.pow(10, ask_decimals) * (
      10_000 - slippage_bps
    )
    let d = denominator * math.pow(10, offer_decimals) * 10_000
    Some(( n + d - 1 ) / d)
  }
}

pub fn budget_day(lower_ms: Int, upper_exclusive_ms: Int) -> Option<Int> {
  if lower_ms < 0 || upper_exclusive_ms <= lower_ms {
    None
  } else {
    let day = lower_ms / 86_400_000
    if day == ( upper_exclusive_ms - 1 ) / 86_400_000 {
      Some(day)
    } else {
      None
    }
  }
}

pub fn charge(
  previous_day: Int,
  day: Int,
  used_trades: Int,
  used_lovelace: Int,
  charge_lovelace: Int,
  count_cap: Int,
  capital_cap: Int,
) -> Option<(Int, Int)> {
  if previous_day < 0 || day < previous_day || used_trades < 0 || used_lovelace < 0 || charge_lovelace <= 0 || count_cap <= 0 || capital_cap <= 0 {
    None
  } else {
    let (trades, capital) = if day == previous_day {
      (used_trades, used_lovelace)
    } else {
      (0, 0)
    }
    if trades + 1 <= count_cap && capital + charge_lovelace <= capital_cap {
      Some((trades + 1, capital + charge_lovelace))
    } else {
      None
    }
  }
}
