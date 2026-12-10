use aiken/crypto.{VerificationKeyHash}
use cardano/address.{VerificationKey}
use contracts_library/authorization
use invariants.{budget_day, charge, minimum_out}
use model.{AgentKey, PendingRebalance, VaultStatus}

test frozen_slippage_rejects_77_22() {
  expect Some(threshold) = minimum_out(120_000_000, 163, 250, 6, 6, 100)
  let accepts_minimum = fn(minimum_atoms) { minimum_atoms >= threshold }
  threshold == 77_457_600 && accepts_minimum(77_457_600) && !accepts_minimum(
    77_457_599,
  ) && !accepts_minimum(77_220_000)
}

test ceiling_applies_only_after_scaling() {
  minimum_out(120_000_000, 163, 250, 6, 2, 100) == Some(7_746)
}

test invalid_oracle_denominator() {
  minimum_out(120_000_000, 163, 0, 6, 6, 100) == None
}

test price_is_reduced_and_bounded() {
  minimum_out(120_000_000, 652, 1000, 6, 6, 100) == None && minimum_out(
    120_000_000,
    1_000_000_000_000_000_001,
    1,
    6,
    6,
    100,
  ) == None
}

test invalid_decimal_and_bps_bounds() {
  minimum_out(1, 1, 1, 19, 6, 100) == None && minimum_out(1, 1, 1, 6, 6, 10_000) == None
}

test midnight_is_exclusive() {
  budget_day(86_399_999, 86_400_000) == Some(0) && budget_day(
    86_400_000,
    86_400_001,
  ) == Some(1)
}

test cross_day_range_rejected() {
  budget_day(86_399_999, 86_400_001) == None
}

test daily_count_and_capital_are_independent() {
  charge(3, 3, 2, 10, 1, 2, 100) == None && charge(3, 3, 0, 99, 2, 2, 100) == None && charge(
    3,
    3,
    1,
    99,
    1,
    2,
    100,
  ) == Some((2, 100))
}

test rollover_resets_only_for_new_day() {
  charge(3, 2, 2, 100, 1, 2, 100) == None && charge(3, 4, 2, 100, 1, 2, 100) == Some(
    (1, 1),
  )
}

test upstream_key_authority_is_credential_specific() {
  let owner: VerificationKeyHash = #"11111111111111111111111111111111111111111111111111111111"
  let agent: VerificationKeyHash = #"22222222222222222222222222222222222222222222222222222222"
  let AgentKey { key, .. } = AgentKey { key: agent, valid_until_ms: 10 }
  authorization.is_authorized(VerificationKey(owner), [owner], []) && !authorization.is_authorized(
    VerificationKey(owner),
    [key],
    [],
  )
}

test pending_wire_shape_round_trip() {
  let state = PendingRebalance(
    model.PendingOrder {
      marker_name: #"01",
      submitted_nonce: 1,
      offered_atoms: 120_000_000,
      min_out_atoms: 77_457_600,
      oracle_sequence: 3,
      expires_at_ms: 1000,
      batcher_fee_lovelace: 1_000_000,
      order_deposit_lovelace: 2_000_000,
    },
  )
  let data: Data = state
  expect decoded: VaultStatus = data
  decoded == state
}
