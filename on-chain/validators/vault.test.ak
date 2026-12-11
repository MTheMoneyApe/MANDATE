use aiken/builtin
use aiken/crypto.{blake2b_256}
use aiken/interval
use cardano/address.{VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use vault
use vault/accounting
use vault/model.{
  AgentKey, AssetId, BurnVault, CancelRebalance, CloseVault, CreateVault,
  Deposit, EmergencyWithdraw, Idle, OracleReference, PendingOrder,
  PendingRebalance, RebalanceIntent, RevokeAgent, SettleRebalance,
  SubmitRebalance, UpdatePolicy, VaultAction, VaultDatum, VaultPolicy,
}

const owner = #"11111111111111111111111111111111111111111111111111111111"

const stranger = #"22222222222222222222222222222222222222222222222222222222"

const policy = #"33333333333333333333333333333333333333333333333333333333"

const token_policy = #"44444444444444444444444444444444444444444444444444444444"

const tx_id =
  #"5555555555555555555555555555555555555555555555555555555555555555"

const seed = OutputReference { transaction_id: tx_id, output_index: 0 }

const own_ref = OutputReference { transaction_id: tx_id, output_index: 1 }

fn datum() -> VaultDatum {
  VaultDatum {
    version: 2,
    owner: VerificationKey(owner),
    payout: address.from_verification_key(owner),
    policy: VaultPolicy {
      oracle: OracleReference {
        policy: stranger,
        name: "oracle",
        script: stranger,
        updater: VerificationKey(stranger),
        offer: AssetId { policy: #"", name: #"" },
        ask: AssetId { policy: token_policy, name: "test" },
        offer_decimals: 6,
        ask_decimals: 6,
      },
      adapter_script: stranger,
      order_marker_policy: stranger,
      max_oracle_age_ms: 60_000,
      max_validity_ms: 10_000,
      max_order_lifetime_ms: 60_000,
      max_slippage_bps: 100,
      max_trades_per_day: 4,
      max_trade_lovelace: 10_000_000,
      max_daily_lovelace: 20_000_000,
      max_batcher_fee_lovelace: 1_000_000,
      max_order_deposit_lovelace: 2_000_000,
      min_vault_lovelace: 3_000_000,
      max_trade_bps: 2500,
      cooldown_ms: 60_000,
    },
    policy_version: 0,
    agent: None,
    nonce: 0,
    budget_day: 0,
    trades_used: 0,
    lovelace_used: 0,
    status: Idle,
  }
}

fn vault_output(data: VaultDatum) -> Output {
  Output {
    address: address.from_script(policy),
    value: assets.from_lovelace(5_000_000)
      |> assets.add(token_policy, "test", 4)
      |> assets.add(policy, vault.thread_name(seed), 1),
    datum: InlineDatum(data),
    reference_script: None,
  }
}

fn key_output(to: ByteArray, value: assets.Assets) -> Output {
  Output {
    address: address.from_verification_key(to),
    value,
    datum: NoDatum,
    reference_script: None,
  }
}

fn create_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: seed,
        output: key_output(
          owner,
          assets.from_lovelace(5_000_000)
            |> assets.add(token_policy, "test", 4),
        ),
      },
    ],
    outputs: [vault_output(datum())],
    mint: assets.from_asset(policy, vault.thread_name(seed), 1),
    extra_signatories: [owner],
    validity_range: interval.between(1, 1000),
  }
}

fn spend_tx(current: VaultDatum, outputs: List<Output>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [Input { output_reference: own_ref, output: vault_output(current) }],
    outputs,
  }
}

fn top_up(next: VaultDatum) -> Output {
  let output = vault_output(next)
  Output { ..output, value: assets.add(output.value, #"", #"", 1_000_000) }
}

fn deposit_tx() -> Transaction {
  let tx = spend_tx(datum(), [top_up(VaultDatum { ..datum(), nonce: 1 })])
  let donation = Input {
    output_reference: seed,
    output: key_output(stranger, assets.from_lovelace(1_000_000)),
  }
  Transaction { ..tx, inputs: [donation, ..tx.inputs] }
}

fn close_tx(current: VaultDatum) -> Transaction {
  let payout = assets.add(
    vault_output(current).value,
    policy,
    vault.thread_name(seed),
    -1,
  )
  Transaction {
    ..spend_tx(current, [key_output(owner, payout)]),
    extra_signatories: [owner],
    mint: assets.from_asset(policy, vault.thread_name(seed), -1),
  }
}

test thread_name_matches_mesh_golden_vector() {
  vault.thread_name(seed) == #"5e4694bf041dae12c1ebf738490e7b7eeb1de44a17ac58ab6c4dc1c6af6e044d"
}

test create_vault() {
  vault.vault.mint(seed, CreateVault, policy, create_tx())
}

test create_requires_owner_signature() fail {
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..create_tx(), extra_signatories: [] },
  )
}

test create_requires_seed() fail {
  let tx = create_tx()
  expect [input] = tx.inputs
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..tx, inputs: [Input { ..input, output_reference: own_ref }] },
  )
}

test create_rejects_duplicate_nft() fail {
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction {
      ..create_tx(),
      mint: assets.from_asset(policy, vault.thread_name(seed), 2),
    },
  )
}

test create_rejects_nft_at_external_address() fail {
  let external = key_output(stranger, vault_output(datum()).value)
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [external] },
  )
}

test create_rejects_script_owner() fail {
  let data = VaultDatum { ..datum(), owner: address.Script(owner) }
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(data)] },
  )
}

test create_rejects_script_payout() fail {
  let data = VaultDatum { ..datum(), payout: address.from_script(stranger) }
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(data)] },
  )
}

test create_rejects_unknown_version() fail {
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction {
      ..create_tx(),
      outputs: [vault_output(VaultDatum { ..datum(), version: 1 })],
    },
  )
}

test create_rejects_invalid_policy() fail {
  let data = datum()
  let bad = VaultDatum {
    ..data,
    policy: VaultPolicy { ..data.policy, max_trades_per_day: 0 },
  }
  vault.vault.mint(
    seed,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(bad)] },
  )
}

test deposit_preserves_assets_and_increments_nonce() {
  vault.vault.spend(seed, Some(datum()), Deposit, own_ref, deposit_tx())
}

test deposit_accepts_funded_multiasset_increase() {
  let tx = deposit_tx()
  expect [funding, input] = tx.inputs
  expect [output] = tx.outputs
  let with_tokens = Output {
    ..funding.output,
    value: assets.add(funding.output.value, token_policy, "test", 2),
  }
  let continuation = Output {
    ..output,
    value: assets.add(output.value, token_policy, "test", 2),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction {
      ..tx,
      inputs: [Input { ..funding, output: with_tokens }, input],
      outputs: [continuation],
    },
  )
}

test deposit_rejects_missing_continuation() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction { ..deposit_tx(), outputs: [] },
  )
}

test deposit_rejects_multiple_vault_outputs() fail {
  let tx = deposit_tx()
  expect [output] = tx.outputs
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction {
      ..tx,
      outputs: [
        output,
        key_output(owner, assets.from_lovelace(1_000_000)),
        Output { ..output, value: assets.from_lovelace(1_000_000) },
      ],
    },
  )
}

test deposit_rejects_wrong_script() fail {
  expect [output] = deposit_tx().outputs
  let tx = Transaction {
    ..deposit_tx(),
    outputs: [Output { ..output, address: address.from_script(stranger) }],
  }
  vault.vault.spend(seed, Some(datum()), Deposit, own_ref, tx)
}

test deposit_rejects_wrong_stake_credential() fail {
  expect [output] = deposit_tx().outputs
  let tx = Transaction {
    ..deposit_tx(),
    outputs: [
      Output {
        ..output,
        address: address.with_delegation_key(output.address, stranger),
      },
    ],
  }
  vault.vault.spend(seed, Some(datum()), Deposit, own_ref, tx)
}

test deposit_rejects_thread_sent_to_external_address() fail {
  expect [output] = deposit_tx().outputs
  let external = key_output(
    stranger,
    assets.from_asset(policy, vault.thread_name(seed), 1),
  )
  let continuation = Output {
    ..output,
    value: assets.add(output.value, policy, vault.thread_name(seed), -1),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction { ..deposit_tx(), outputs: [continuation, external] },
  )
}

test deposit_rejects_changed_owner() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(
      datum(),
      [
        top_up(
          VaultDatum { ..datum(), nonce: 1, owner: VerificationKey(stranger) },
        ),
      ],
    ),
  )
}

test deposit_rejects_changed_payout() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(
      datum(),
      [
        top_up(
          VaultDatum {
            ..datum(),
            nonce: 1,
            payout: address.from_verification_key(stranger),
          },
        ),
      ],
    ),
  )
}

test deposit_rejects_changed_policy() fail {
  let current = datum()
  let changed = VaultDatum {
    ..current,
    nonce: 1,
    policy: VaultPolicy { ..current.policy, max_trades_per_day: 9 },
  }
  vault.vault.spend(
    seed,
    Some(current),
    Deposit,
    own_ref,
    spend_tx(current, [top_up(changed)]),
  )
}

test deposit_rejects_invalid_datum() fail {
  expect [output] = deposit_tx().outputs
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(datum(), [Output { ..output, datum: InlineDatum(17) }]),
  )
}

test deposit_rejects_incorrect_nonce() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(datum(), [top_up(VaultDatum { ..datum(), nonce: 2 })]),
  )
}

test deposit_rejects_lovelace_decrease() fail {
  let output = vault_output(VaultDatum { ..datum(), nonce: 1 })
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(
      datum(),
      [Output { ..output, value: assets.add(output.value, #"", #"", -1) }],
    ),
  )
}

test deposit_rejects_multiasset_loss_despite_ada_increase() fail {
  expect [output] = deposit_tx().outputs
  let reduced = Output {
    ..output,
    value: assets.add(output.value, token_policy, "test", -1),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(datum(), [reduced]),
  )
}

test deposit_rejects_other_script_input() fail {
  let tx = deposit_tx()
  let extra = Input {
    output_reference: OutputReference { ..seed, output_index: 2 },
    output: vault_output(datum()),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction { ..tx, inputs: [extra, ..tx.inputs] },
  )
}

test deposit_rejects_mint_or_burn() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction {
      ..deposit_tx(),
      mint: assets.from_asset(policy, vault.thread_name(seed), -1),
    },
  )
}

test unsupported_action_fails_closed() fail {
  vault.vault.spend(seed, Some(datum()), SettleRebalance, own_ref, deposit_tx())
}

test close_authorizes_spend_and_burn() {
  let tx = close_tx(datum())
  vault.vault.spend(seed, Some(datum()), CloseVault, own_ref, tx) && vault.vault.mint(
    seed,
    BurnVault,
    policy,
    tx,
  )
}

test close_requires_owner() fail {
  let tx = Transaction { ..close_tx(datum()), extra_signatories: [stranger] }
  vault.vault.spend(seed, Some(datum()), CloseVault, own_ref, tx)
}

test burn_requires_owner() fail {
  let tx = Transaction { ..close_tx(datum()), extra_signatories: [stranger] }
  vault.vault.mint(seed, BurnVault, policy, tx)
}

test pending_vault_cannot_close() fail {
  let current = VaultDatum {
    ..datum(),
    status: PendingRebalance(
      PendingOrder {
        marker_name: "test",
        submitted_nonce: 1,
        offered_atoms: 1,
        min_out_atoms: 1,
        oracle_sequence: 1,
        expires_at_ms: 9000,
        batcher_fee_lovelace: 0,
        order_deposit_lovelace: 0,
      },
    ),
  }
  vault.vault.spend(seed, Some(current), CloseVault, own_ref, close_tx(current))
}

test close_requires_exact_burn() fail {
  vault.vault.spend(
    seed,
    Some(datum()),
    CloseVault,
    own_ref,
    Transaction { ..close_tx(datum()), mint: assets.zero },
  )
}

test close_requires_correct_destination() fail {
  expect [payout] = close_tx(datum()).outputs
  let bad = Output {
    ..payout,
    address: address.from_verification_key(stranger),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    CloseVault,
    own_ref,
    Transaction { ..close_tx(datum()), outputs: [bad] },
  )
}

test close_requires_every_asset_returned() fail {
  expect [payout] = close_tx(datum()).outputs
  let bad = Output {
    ..payout,
    value: assets.add(payout.value, token_policy, "test", -1),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    CloseVault,
    own_ref,
    Transaction { ..close_tx(datum()), outputs: [bad] },
  )
}

test close_rejects_vault_change() fail {
  let tx = close_tx(datum())
  let surplus = Output {
    ..vault_output(datum()),
    value: assets.from_lovelace(2_000_000),
  }
  vault.vault.spend(
    seed,
    Some(datum()),
    CloseVault,
    own_ref,
    Transaction { ..tx, outputs: [surplus, ..tx.outputs] },
  )
}

fn funded_state() -> VaultDatum {
  VaultDatum {
    ..datum(),
    trades_used: 2,
    lovelace_used: 4_000_000,
    nonce: 3,
    policy_version: 2,
  }
}

fn enrolled(current: VaultDatum) -> VaultDatum {
  VaultDatum {
    ..current,
    agent: Some(AgentKey { key: stranger, valid_until_ms: 100_000 }),
  }
}

fn advance(current: VaultDatum) -> VaultDatum {
  VaultDatum {
    ..current,
    nonce: current.nonce + 1,
    policy_version: current.policy_version + 1,
  }
}

fn admin_tx(current: VaultDatum, next: VaultDatum) -> Transaction {
  Transaction {
    ..spend_tx(current, [vault_output(next)]),
    extra_signatories: [owner],
    validity_range: interval.between(500, 999),
  }
}

fn admin_spend(
  current: VaultDatum,
  action: VaultAction,
  tx: Transaction,
) -> Bool {
  vault.vault.spend(seed, Some(current), action, own_ref, tx)
}

test owner_can_register_and_rotate_agent() {
  let current = funded_state()
  let registered = enrolled(advance(current))
  let rotated = VaultDatum {
    ..advance(registered),
    agent: Some(AgentKey { key: token_policy, valid_until_ms: 110_000 }),
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, registered)) && admin_spend(
    registered,
    UpdatePolicy,
    admin_tx(registered, rotated),
  )
}

test owner_can_update_policy_below_already_used_budget() {
  let current = enrolled(funded_state())
  let next = VaultDatum {
    ..advance(current),
    policy: VaultPolicy {
      ..current.policy,
      max_trade_lovelace: 1_000_000,
      max_daily_lovelace: 2_000_000,
      max_trades_per_day: 1,
    },
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test owner_can_revoke_even_with_open_validity_interval() {
  let current = enrolled(funded_state())
  let revoked = VaultDatum { ..advance(current), agent: None }
  admin_spend(
    current,
    RevokeAgent,
    Transaction {
      ..admin_tx(current, revoked),
      validity_range: placeholder.validity_range,
    },
  )
}

test agent_cannot_register_itself() fail {
  let current = funded_state()
  let tx = admin_tx(current, enrolled(advance(current)))
  admin_spend(
    current,
    UpdatePolicy,
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test agent_cannot_raise_its_own_limits() fail {
  let current = enrolled(funded_state())
  let next = VaultDatum {
    ..advance(current),
    policy: VaultPolicy { ..current.policy, max_trade_bps: 5000 },
  }
  let tx = admin_tx(current, next)
  admin_spend(
    current,
    UpdatePolicy,
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test agent_cannot_revoke() fail {
  let current = enrolled(funded_state())
  let tx = admin_tx(current, VaultDatum { ..advance(current), agent: None })
  admin_spend(
    current,
    RevokeAgent,
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test agent_expiring_inside_registration_window_is_rejected() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..advance(current),
    agent: Some(AgentKey { key: stranger, valid_until_ms: 999 }),
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test registering_agent_needs_finite_window() fail {
  let current = funded_state()
  let tx = admin_tx(current, enrolled(advance(current)))
  admin_spend(
    current,
    UpdatePolicy,
    Transaction { ..tx, validity_range: placeholder.validity_range },
  )
}

test owner_cannot_be_registered_as_agent() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..advance(current),
    agent: Some(AgentKey { key: owner, valid_until_ms: 100_000 }),
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test policy_rejects_invalid_bps() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..advance(current),
    policy: VaultPolicy { ..current.policy, max_trade_bps: 10_001 },
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test policy_rejects_negative_cooldown() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..advance(current),
    policy: VaultPolicy { ..current.policy, cooldown_ms: -1 },
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test policy_change_cannot_strand_existing_assets() fail {
  let current = funded_state()
  let old = current.policy.oracle
  let next = VaultDatum {
    ..advance(current),
    policy: VaultPolicy {
      ..current.policy,
      oracle: OracleReference {
        ..old,
        ask: AssetId { policy: token_policy, name: "different" },
      },
    },
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_rejects_wrong_nonce() fail {
  let current = funded_state()
  let next = VaultDatum { ..enrolled(advance(current)), nonce: current.nonce }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_rejects_wrong_policy_version() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..enrolled(advance(current)),
    policy_version: current.policy_version,
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_rejects_changed_owner() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..enrolled(advance(current)),
    owner: VerificationKey(token_policy),
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_rejects_changed_payout() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..enrolled(advance(current)),
    payout: address.from_verification_key(stranger),
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_rejects_thread_removal() fail {
  let current = funded_state()
  let tx = admin_tx(current, enrolled(advance(current)))
  expect [output] = tx.outputs
  let without = Output {
    ..output,
    value: assets.add(output.value, policy, vault.thread_name(seed), -1),
  }
  admin_spend(current, UpdatePolicy, Transaction { ..tx, outputs: [without] })
}

test rotation_cannot_reset_count() fail {
  let current = enrolled(funded_state())
  let next = VaultDatum {
    ..advance(current),
    agent: Some(AgentKey { key: token_policy, valid_until_ms: 100_000 }),
    trades_used: 0,
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test policy_update_cannot_reset_capital() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..advance(current),
    lovelace_used: 0,
    policy: VaultPolicy { ..current.policy, max_trade_bps: 1000 },
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test admin_cannot_roll_budget_day() fail {
  let current = funded_state()
  let tx = admin_tx(
    current,
    VaultDatum { ..enrolled(advance(current)), budget_day: 1 },
  )
  admin_spend(current, UpdatePolicy, tx)
}

test deposit_cannot_reset_counters() fail {
  let current = funded_state()
  let next = VaultDatum {
    ..current,
    nonce: current.nonce + 1,
    trades_used: 0,
    lovelace_used: 0,
  }
  admin_spend(current, Deposit, spend_tx(current, [top_up(next)]))
}

fn recovery_tx(current: VaultDatum) -> Transaction {
  let continuation = vault_output(
    VaultDatum { ..advance(current), agent: None },
  )
  let returned = assets.from_lovelace(1_000_000)
    |> assets.add(token_policy, "test", 2)
  Transaction {
    ..spend_tx(
      current,
      [
        Output {
          ..continuation,
          value: assets.difference(continuation.value, returned),
        },
        key_output(owner, returned),
      ],
    ),
    extra_signatories: [owner],
  }
}

test emergency_returns_exact_multiasset_delta_and_preserves_pending_order() {
  let current = VaultDatum {
    ..enrolled(funded_state()),
    status: PendingRebalance(
      PendingOrder {
        marker_name: "test",
        submitted_nonce: 1,
        offered_atoms: 1,
        min_out_atoms: 1,
        oracle_sequence: 1,
        expires_at_ms: 9000,
        batcher_fee_lovelace: 0,
        order_deposit_lovelace: 0,
      },
    ),
  }
  admin_spend(current, EmergencyWithdraw, recovery_tx(current))
}

test agent_cannot_execute_emergency() fail {
  let current = enrolled(funded_state())
  let tx = recovery_tx(current)
  admin_spend(
    current,
    EmergencyWithdraw,
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test emergency_cannot_redirect_payout() fail {
  let current = enrolled(funded_state())
  let tx = recovery_tx(current)
  expect [continuation, payout] = tx.outputs
  admin_spend(
    current,
    EmergencyWithdraw,
    Transaction {
      ..tx,
      outputs: [
        continuation,
        Output { ..payout, address: address.from_verification_key(stranger) },
      ],
    },
  )
}

test emergency_cannot_siphon_tokens() fail {
  let current = enrolled(funded_state())
  let tx = recovery_tx(current)
  expect [continuation, payout] = tx.outputs
  let underpaid = Output {
    ..payout,
    value: assets.add(payout.value, token_policy, "test", -1),
  }
  admin_spend(
    current,
    EmergencyWithdraw,
    Transaction { ..tx, outputs: [continuation, underpaid] },
  )
}

test emergency_cannot_share_payout_with_another_vault() fail {
  let current = enrolled(funded_state())
  let tx = recovery_tx(current)
  let second = vault_output(current)
  let other_input = Input {
    output_reference: seed,
    output: Output { ..second, address: address.from_script(stranger) },
  }
  admin_spend(
    current,
    EmergencyWithdraw,
    Transaction { ..tx, inputs: [other_input, ..tx.inputs] },
  )
}

test emergency_cannot_spend_second_input_at_same_vault() fail {
  let current = funded_state()
  let tx = recovery_tx(current)
  let other_input = Input {
    output_reference: seed,
    output: vault_output(current),
  }
  admin_spend(
    current,
    EmergencyWithdraw,
    Transaction { ..tx, inputs: [other_input, ..tx.inputs] },
  )
}

test cancel_remains_disabled() fail {
  let current = funded_state()
  admin_spend(current, CancelRebalance, admin_tx(current, advance(current)))
}

test submit_remains_disabled_even_with_current_agent() fail {
  let current = enrolled(funded_state())
  let intent = RebalanceIntent {
    vault_ref: own_ref,
    expected_nonce: current.nonce,
    policy_version: current.policy_version,
    oracle_ref: seed,
    oracle_sequence: 1,
    offer: current.policy.oracle.offer,
    ask: current.policy.oracle.ask,
    offered_atoms: 1,
    min_out_atoms: 1,
    order_expires_at_ms: 9000,
    expires_at_ms: 3000,
  }
  let tx = admin_tx(current, advance(current))
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction { ..tx, extra_signatories: [stranger] },
  )
}

test accounting_rejects_expired_agent_and_open_interval() {
  let current = enrolled(funded_state())
  accounting.quote_charge(
    current,
    interval.between(99_999, 100_000),
    None,
    1_000_000,
    20_000_000,
  ) == None && accounting.quote_charge(
    current,
    placeholder.validity_range,
    None,
    1_000_000,
    20_000_000,
  ) == None
}

test accounting_rolls_only_at_utc_boundary() {
  let current = VaultDatum {
    ..funded_state(),
    agent: Some(AgentKey { key: stranger, valid_until_ms: 200_000_000 }),
  }
  accounting.quote_charge(
    current,
    interval.between(86_399_990, 86_399_999),
    None,
    1_000_000,
    20_000_000,
  ) == Some((0, 3, 5_000_000)) && accounting.quote_charge(
    current,
    interval.between(86_399_990, 86_400_000),
    None,
    1_000_000,
    20_000_000,
  ) == None && accounting.quote_charge(
    current,
    interval.between(86_400_000, 86_400_999),
    None,
    1_000_000,
    20_000_000,
  ) == Some((1, 1, 1_000_000)) && accounting.quote_charge(
    VaultDatum { ..current, budget_day: 1 },
    interval.between(500, 999),
    None,
    1_000_000,
    20_000_000,
  ) == None
}

test accounting_enforces_independent_count_and_capital_limits() {
  let current = enrolled(funded_state())
  let range = interval.between(500, 999)
  accounting.quote_charge(current, range, None, 1_000_000, 20_000_000) == Some(
    (0, 3, 5_000_000),
  ) && accounting.quote_charge(
    VaultDatum { ..current, trades_used: 4 },
    range,
    None,
    1_000_000,
    20_000_000,
  ) == None && accounting.quote_charge(
    VaultDatum { ..current, lovelace_used: 20_000_000 },
    range,
    None,
    1_000_000,
    20_000_000,
  ) == None
}

test accounting_enforces_cooldown_and_bps_boundaries() {
  let current = enrolled(funded_state())
  let range = interval.between(60_500, 60_999)
  accounting.quote_charge(current, range, Some(500), 2_000_000, 8_000_000) == Some(
    (0, 3, 6_000_000),
  ) && accounting.quote_charge(current, range, Some(501), 2_000_000, 8_000_000) == None && accounting.quote_charge(
    current,
    range,
    Some(500),
    2_000_001,
    8_000_000,
  ) == None
}

test accounting_rejects_negative_counters_and_amounts() {
  let current = enrolled(funded_state())
  let range = interval.between(500, 999)
  accounting.quote_charge(
    VaultDatum { ..current, trades_used: -1 },
    range,
    None,
    1_000_000,
    20_000_000,
  ) == None && accounting.quote_charge(
    VaultDatum { ..current, lovelace_used: -1 },
    range,
    None,
    1_000_000,
    20_000_000,
  ) == None && accounting.quote_charge(current, range, None, -1, 20_000_000) == None
}

test policy_v2_cbor_matches_mesh() {
  blake2b_256(builtin.serialise_data(datum().policy)) == #"cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4"
}
