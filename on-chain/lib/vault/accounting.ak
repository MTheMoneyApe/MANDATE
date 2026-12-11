//// Deterministic preview of a future charge. No current spend handler calls
//// quote_charge. Its capital arguments must already be in lovelace.

use aiken/interval.{Finite}
use cardano/transaction.{ValidityRange}
use vault/model.{AgentCredential, AgentKey, VaultDatum}

const day_ms = 86_400_000

pub fn utc_day(time_ms: Int) -> Int {
  time_ms / day_ms
}

pub fn finite_window(
  range: ValidityRange,
  max_width_ms: Int,
) -> Option<(Int, Int)> {
  when (range.lower_bound.bound_type, range.upper_bound.bound_type) is {
    (Finite(lower), Finite(upper)) -> {
      let start = if range.lower_bound.is_inclusive {
        lower
      } else {
        lower + 1
      }
      let end = if range.upper_bound.is_inclusive {
        upper + 1
      } else {
        upper
      }
      if start >= 0 && end > start && end - start <= max_width_ms {
        Some((start, end))
      } else {
        None
      }
    }
    _ -> None
  }
}

pub fn agent_covers_window(
  agent: Option<AgentCredential>,
  end_exclusive_ms: Int,
) -> Bool {
  when agent is {
    Some(AgentKey { valid_until_ms, .. }) ->
      end_exclusive_ms > 0 && end_exclusive_ms <= valid_until_ms
    None -> False
  }
}

/// previous_end_ms must come from the last accepted execution in a future ABI.
/// Neither it nor the denominated capital amounts may come from an agent claim.
pub fn quote_charge(
  current: VaultDatum,
  range: ValidityRange,
  previous_end_ms: Option<Int>,
  trade_lovelace: Int,
  capital_lovelace: Int,
) -> Option<(Int, Int, Int)> {
  if current.budget_day < 0 || current.trades_used < 0 || current.lovelace_used < 0 || trade_lovelace <= 0 || capital_lovelace <= 0 {
    None
  } else {
    when finite_window(range, current.policy.max_validity_ms) is {
      None -> None
      Some((start, end)) -> {
        let day = utc_day(start)
        let cooldown_met = when previous_end_ms is {
          None -> True
          Some(last_end) ->
            last_end > 0 && start >= last_end + current.policy.cooldown_ms
        }
        let (count, used) = if day == current.budget_day {
          (current.trades_used, current.lovelace_used)
        } else {
          (0, 0)
        }
        if day >= current.budget_day && day == utc_day(end - 1) && cooldown_met && agent_covers_window(
          current.agent,
          end,
        ) && trade_lovelace <= current.policy.max_trade_lovelace && trade_lovelace * 10_000 <= capital_lovelace * current.policy.max_trade_bps && count + 1 <= current.policy.max_trades_per_day && used + trade_lovelace <= current.policy.max_daily_lovelace {
          Some((day, count + 1, used + trade_lovelace))
        } else {
          None
        }
      }
    }
  }
}
