use aiken/builtin
use aiken/crypto.{blake2b_256}
use aiken/interval
use cardano/address.{Inline, Script, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Spend, Transaction,
  placeholder,
}
use contracts_library/settings/types.{SettingsDatum}
use minswap_v2_adapter.{CancelOrder, SettleOrder}
use oracle_feed
use vault
use vault/accounting
use vault/escrow
use vault/execution
use vault/model.{
  AgentKey, AssetId, BurnVault, CancelRebalance, Charli3FeedV1, CloseVault,
  CreateVault, Deposit, EmergencyWithdraw, FeedDatum, Idle, MandateFeedV1,
  MinswapOrderDatum, OracleDatum, OracleReference, OrderNoDatum, PendingOrder,
  PendingRebalance, RebalanceIntent, RevokeAgent, SettleRebalance, Signature,
  SpecificAmount, SpendScript, SubmitRebalance, SwapExactIn, UpdatePolicy,
  VaultAction, VaultDatum, VaultPolicy, WithdrawScript,
}
use vault/oracle
use vault/settings.{OracleRegistryEntry, VaultSettings}

const owner = #"11111111111111111111111111111111111111111111111111111111"

const stranger = #"22222222222222222222222222222222222222222222222222222222"

const policy = #"33333333333333333333333333333333333333333333333333333333"

const token_policy = #"44444444444444444444444444444444444444444444444444444444"

const adapter = #"66666666666666666666666666666666666666666666666666666666"

const settings_policy = #"77777777777777777777777777777777777777777777777777777777"

const settings_token_name = "SETTINGS"

const order_script = #"88888888888888888888888888888888888888888888888888888888"

const lp_policy = #"99999999999999999999999999999999999999999999999999999999"

const charli3_policy = #"1116903479e7320b8e4592207aaebf627898267fcd80e2d9646cbf07"

const charli3_script = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const tx_id =
  #"5555555555555555555555555555555555555555555555555555555555555555"

const seed = OutputReference { transaction_id: tx_id, output_index: 0 }

const own_ref = OutputReference { transaction_id: tx_id, output_index: 1 }

const escrow_ref = OutputReference { transaction_id: tx_id, output_index: 2 }

const settings_ref = OutputReference { transaction_id: tx_id, output_index: 3 }

fn default_settings() -> VaultSettings {
  VaultSettings {
    pause_protocol: False,
    global_max_batcher_fee_lovelace: 2_000_000,
    authorized_oracles: [
      OracleRegistryEntry {
        policy: stranger,
        name: oracle.feed_name,
        script: stranger,
        updater: VerificationKey(token_policy),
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
    authorized_adapter_scripts: [adapter],
  }
}

fn settings_output(s: VaultSettings) -> Output {
  let raw_current: Data = s
  Output {
    address: address.from_script(settings_policy),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(settings_policy, settings_token_name, 1),
    datum: InlineDatum(
      SettingsDatum { current: raw_current, next: None, next_apply: None },
    ),
    reference_script: None,
  }
}

fn datum() -> VaultDatum {
  VaultDatum {
    version: 4,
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
      adapter_script: adapter,
      order_script,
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
    last_execution_end_ms: None,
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
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    create_tx(),
  )
}

test create_requires_owner_signature() fail {
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..tx, inputs: [Input { ..input, output_reference: own_ref }] },
  )
}

test create_rejects_duplicate_nft() fail {
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [external] },
  )
}

test create_rejects_script_owner() fail {
  let data = VaultDatum { ..datum(), owner: address.Script(owner) }
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(data)] },
  )
}

test create_rejects_script_payout() fail {
  let data = VaultDatum { ..datum(), payout: address.from_script(stranger) }
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(data)] },
  )
}

test create_rejects_unknown_version() fail {
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction {
      ..create_tx(),
      outputs: [vault_output(VaultDatum { ..datum(), version: 3 })],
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
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(bad)] },
  )
}

test deposit_preserves_assets_and_increments_nonce() {
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), Deposit, own_ref, deposit_tx())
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), Deposit, own_ref, tx)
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
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), Deposit, own_ref, tx)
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
    settings_policy,
    settings_token_name,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction { ..deposit_tx(), outputs: [continuation, external] },
  )
}

test deposit_rejects_changed_owner() fail {
  vault.vault.spend(
    seed,
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
    Some(datum()),
    Deposit,
    own_ref,
    spend_tx(datum(), [Output { ..output, datum: InlineDatum(17) }]),
  )
}

test deposit_rejects_incorrect_nonce() fail {
  vault.vault.spend(
    seed,
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction { ..tx, inputs: [extra, ..tx.inputs] },
  )
}

test deposit_rejects_mint_or_burn() fail {
  vault.vault.spend(
    seed,
    settings_policy,
    settings_token_name,
    Some(datum()),
    Deposit,
    own_ref,
    Transaction {
      ..deposit_tx(),
      mint: assets.from_asset(policy, vault.thread_name(seed), -1),
    },
  )
}

test settle_without_escrow_fails_closed() fail {
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), SettleRebalance, own_ref, deposit_tx())
}

test close_authorizes_spend_and_burn() {
  let tx = close_tx(datum())
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), CloseVault, own_ref, tx) && vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    BurnVault,
    policy,
    tx,
  )
}

test close_requires_owner() fail {
  let tx = Transaction { ..close_tx(datum()), extra_signatories: [stranger] }
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(datum()), CloseVault, own_ref, tx)
}

test burn_requires_owner() fail {
  let tx = Transaction { ..close_tx(datum()), extra_signatories: [stranger] }
  vault.vault.mint(seed, settings_policy, settings_token_name, BurnVault, policy, tx)
}

test pending_vault_cannot_close() fail {
  let current = VaultDatum {
    ..datum(),
    status: PendingRebalance(
      PendingOrder {
        order_id: "test",
        asset_in: AssetId { policy: #"", name: #"" },
        amount_in: 1,
        expected_min_out: 1,
        deadline: 9000,
        nonce: 1,
        oracle_sequence: 1,
        batcher_fee_lovelace: 700_000,
        order_deposit_lovelace: 2_000_000,
      },
    ),
  }
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(current), CloseVault, own_ref, close_tx(current))
}

test close_requires_exact_burn() fail {
  vault.vault.spend(
    seed,
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
    settings_policy,
    settings_token_name,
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
  vault.vault.spend(seed, settings_policy, settings_token_name, Some(current), action, own_ref, tx)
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
        order_id: "test",
        asset_in: AssetId { policy: #"", name: #"" },
        amount_in: 1,
        expected_min_out: 1,
        deadline: 9000,
        nonce: 1,
        oracle_sequence: 1,
        batcher_fee_lovelace: 700_000,
        order_deposit_lovelace: 2_000_000,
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

test cancel_without_pending_escrow_fails_closed() fail {
  let current = funded_state()
  admin_spend(current, CancelRebalance, admin_tx(current, advance(current)))
}

test submit_without_valid_order_fails_even_with_current_agent() fail {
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

test policy_v4_cbor_matches_deterministic_hash() {
  blake2b_256(builtin.serialise_data(datum().policy)) == #"a69967fe3c92673fcfe9d28e0567c01bed94cdd8025a69430b6a71a37a22b7b6"
}

fn observation() -> OracleDatum {
  OracleDatum {
    version: 1,
    offer: datum().policy.oracle.offer,
    ask: datum().policy.oracle.ask,
    offer_decimals: 6,
    ask_decimals: 6,
    numerator: 163,
    denominator: 250,
    observed_at_ms: 350,
    sequence: 0,
  }
}

fn feed_output(price: OracleDatum) -> Output {
  Output {
    address: address.from_script(stranger),
    value: assets.from_lovelace(3_000_000)
      |> assets.add(stranger, oracle.feed_name, 1),
    datum: InlineDatum(FeedDatum { updater: token_policy, observation: price }),
    reference_script: None,
  }
}

fn guard_state() -> VaultDatum {
  let base = enrolled(datum())
  let prior = base.policy.oracle
  VaultDatum {
    ..base,
    policy: VaultPolicy {
      ..base.policy,
      oracle: OracleReference {
        ..prior,
        name: oracle.feed_name,
        updater: VerificationKey(token_policy),
      },
      max_oracle_age_ms: 800,
      max_trade_lovelace: 120_000_000,
      max_daily_lovelace: 240_000_000,
    },
  }
}

fn planned(
  current: VaultDatum,
  offer: Int,
  end: Int,
  day: Int,
  count: Int,
  used: Int,
) -> Output {
  let next = vault_output(
    VaultDatum {
      ..current,
      nonce: current.nonce + 1,
      last_execution_end_ms: Some(end),
      budget_day: day,
      trades_used: count,
      lovelace_used: used,
    },
  )
  Output {
    ..next,
    value: assets.add(next.value, #"", #"", 495_000_000 - offer),
  }
}

fn guard_tx(
  current: VaultDatum,
  price: OracleDatum,
  offered: Int,
) -> (RebalanceIntent, Transaction) {
  let locked = vault_output(current)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: own_ref,
        output: Output {
          ..locked,
          value: assets.add(locked.value, #"", #"", 495_000_000),
        },
      },
    ],
    outputs: [
      planned(
        current,
        offered,
        1000,
        0,
        current.trades_used + 1,
        current.lovelace_used + offered,
      ),
    ],
    reference_inputs: [
      Input { output_reference: seed, output: feed_output(price) },
      Input {
        output_reference: settings_ref,
        output: settings_output(default_settings()),
      },
    ],
    extra_signatories: [stranger],
    validity_range: interval.between(500, 999),
  }
  let minimum = ( offered * 163 * 9900 + 2_500_000 - 1 ) / 2_500_000
  (
    RebalanceIntent {
      vault_ref: own_ref,
      expected_nonce: current.nonce,
      policy_version: current.policy_version,
      oracle_ref: seed,
      oracle_sequence: 0,
      offer: current.policy.oracle.offer,
      ask: current.policy.oracle.ask,
      offered_atoms: offered,
      min_out_atoms: minimum,
      order_expires_at_ms: 2000,
      expires_at_ms: 1000,
    },
    tx,
  )
}

fn preview(intent: RebalanceIntent, tx: Transaction) -> Bool {
  execution.check(
    own_ref,
    policy,
    vault.thread_name(seed),
    intent,
    default_settings(),
    tx,
  )
}

test guard_accepts_exact_77457600_and_actual_debit() {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  intent.min_out_atoms == 77_457_600 && preview(intent, tx)
}

test guard_rejects_77220000() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, min_out_atoms: 77_220_000 }, tx)
}

test guard_rejects_one_atom_below_threshold() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, min_out_atoms: 77_457_599 }, tx)
}

test guard_rejects_counterfeit_feed_nft() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  expect [reference] = tx.reference_inputs
  let false_value = assets.from_asset(owner, oracle.feed_name, 1)
  let fake = Output { ..reference.output, value: false_value }
  preview(
    intent,
    Transaction {
      ..tx,
      reference_inputs: [Input { ..reference, output: fake }],
    },
  )
}

test guard_rejects_wrong_feed_quantity() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  expect [reference] = tx.reference_inputs
  let fake = Output {
    ..reference.output,
    value: assets.add(reference.output.value, stranger, oracle.feed_name, 1),
  }
  preview(
    intent,
    Transaction {
      ..tx,
      reference_inputs: [Input { ..reference, output: fake }],
    },
  )
}

test guard_rejects_swapped_reference() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, oracle_ref: own_ref }, tx)
}

test guard_rejects_wrong_feed_address() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  expect [reference] = tx.reference_inputs
  let fake = Output { ..reference.output, address: address.from_script(owner) }
  preview(
    intent,
    Transaction {
      ..tx,
      reference_inputs: [Input { ..reference, output: fake }],
    },
  )
}

test guard_rejects_wrong_publisher_identity() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  expect [reference] = tx.reference_inputs
  let fake = Output {
    ..reference.output,
    datum: InlineDatum(FeedDatum { updater: owner, observation: observation() }),
  }
  preview(
    intent,
    Transaction {
      ..tx,
      reference_inputs: [Input { ..reference, output: fake }],
    },
  )
}

test guard_rejects_stale_price() fail {
  let (intent, tx) = guard_tx(
    guard_state(),
    OracleDatum { ..observation(), observed_at_ms: 198 },
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_future_price() fail {
  let (intent, tx) = guard_tx(
    guard_state(),
    OracleDatum { ..observation(), observed_at_ms: 501 },
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_inverted_pair() fail {
  let prior = observation()
  let price = OracleDatum {
    ..prior,
    offer: prior.ask,
    ask: prior.offer,
    numerator: 250,
    denominator: 163,
  }
  let (intent, tx) = guard_tx(guard_state(), price, 120_000_000)
  preview(intent, tx)
}

test guard_rejects_wrong_decimals() fail {
  let (intent, tx) = guard_tx(
    guard_state(),
    OracleDatum { ..observation(), ask_decimals: 2 },
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_manipulated_sequence_and_zero_denominator() {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  let original = oracle.fresh_price(
    guard_state().policy,
    default_settings(),
    seed,
    intent.oracle_sequence,
    tx,
  )
  original.numerator == 163 && !oracle.valid_observation(
    OracleDatum { ..original, denominator: 0 },
  )
}

test guard_rejects_wrong_sequence() fail {
  let (intent, tx) = guard_tx(
    guard_state(),
    OracleDatum { ..observation(), sequence: 1 },
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_revoked_agent() fail {
  let (intent, tx) = guard_tx(
    VaultDatum { ..guard_state(), agent: None },
    observation(),
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_replayed_nonce() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, expected_nonce: 1 }, tx)
}

test guard_rejects_old_policy_version() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, policy_version: 1 }, tx)
}

test guard_rejects_untruthful_offered_amount() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  preview(RebalanceIntent { ..intent, offered_atoms: 1 }, tx)
}

test guard_enforces_persistent_cooldown() fail {
  let (intent, tx) = guard_tx(
    VaultDatum { ..guard_state(), last_execution_end_ms: Some(499) },
    observation(),
    120_000_000,
  )
  preview(intent, tx)
}

test guard_rejects_daily_budget_exceeded_by_one() fail {
  let current = VaultDatum { ..guard_state(), lovelace_used: 120_000_001 }
  let (intent, tx) = guard_tx(current, observation(), 120_000_000)
  preview(intent, tx)
}

test guard_rejects_small_trades_after_count_exhausted() fail {
  let current = VaultDatum {
    ..guard_state(),
    trades_used: 4,
    lovelace_used: 4_000,
  }
  let (intent, tx) = guard_tx(current, observation(), 1_000)
  preview(intent, tx)
}

test guard_cannot_reset_accounting_or_cooldown_in_continuation() fail {
  let current = guard_state()
  let (intent, tx) = guard_tx(current, observation(), 120_000_000)
  let next = planned(current, 120_000_000, 1000, 1, 0, 0)
  preview(intent, Transaction { ..tx, outputs: [next] })
}

test quote_rounds_up_in_two_decimal_asset() {
  let price = OracleDatum { ..observation(), ask_decimals: 2 }
  oracle.ceil_quote(120_000_000, price, 100) == 7746 && oracle.ceil_quote(
    1,
    price,
    100,
  ) == 1
}

fn publish_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: seed,
        output: key_output(token_policy, assets.from_lovelace(3_000_000)),
      },
    ],
    outputs: [feed_output(observation())],
    extra_signatories: [token_policy],
    validity_range: interval.between(350, 449),
    mint: assets.from_asset(stranger, oracle.feed_name, 1),
  }
}

fn refresh_tx(price: OracleDatum) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input { output_reference: own_ref, output: feed_output(observation()) },
    ],
    outputs: [feed_output(price)],
    extra_signatories: [token_policy],
    validity_range: interval.between(500, 999),
  }
}

test feed_one_shot_publish_and_authorized_refresh() {
  let price = OracleDatum {
    ..observation(),
    observed_at_ms: 500,
    sequence: 1,
    numerator: 161,
  }
  oracle_feed.oracle_feed.mint(
    seed,
    token_policy,
    oracle_feed.Publish,
    stranger,
    publish_tx(),
  ) && oracle_feed.oracle_feed.spend(
    seed,
    token_policy,
    Some(FeedDatum { updater: token_policy, observation: observation() }),
    oracle_feed.Publish,
    own_ref,
    refresh_tx(price),
  )
}

test feed_rejects_unauthorized_price_change() fail {
  let price = OracleDatum {
    ..observation(),
    observed_at_ms: 500,
    sequence: 1,
    numerator: 199,
  }
  oracle_feed.oracle_feed.spend(
    seed,
    token_policy,
    Some(FeedDatum { updater: token_policy, observation: observation() }),
    oracle_feed.Publish,
    own_ref,
    Transaction { ..refresh_tx(price), extra_signatories: [stranger] },
  )
}

test feed_rejects_mislabeled_observation_time() fail {
  let price = OracleDatum { ..observation(), observed_at_ms: 501, sequence: 1 }
  oracle_feed.oracle_feed.spend(
    seed,
    token_policy,
    Some(FeedDatum { updater: token_policy, observation: observation() }),
    oracle_feed.Publish,
    own_ref,
    refresh_tx(price),
  )
}

test vault_datum_v4_hash_matches_deterministic_hash() {
  blake2b_256(builtin.serialise_data(datum())) == #"e1175447c543adfe99baa52328abdebfa5692604ab9ca18dc623d0d1402650c0"
}

test guard_rollover_cannot_straddle_midnight() fail {
  let day = 86_400_000
  let current = VaultDatum {
    ..guard_state(),
    agent: Some(AgentKey { key: stranger, valid_until_ms: day + 5000 }),
  }
  let (intent, tx) = guard_tx(
    current,
    OracleDatum { ..observation(), observed_at_ms: day - 500 },
    120_000_000,
  )
  let rollover = RebalanceIntent {
    ..intent,
    expires_at_ms: day + 1000,
    order_expires_at_ms: day + 2000,
  }
  let next = planned(current, 120_000_000, day + 300, 0, 1, 120_000_000)
  preview(
    rollover,
    Transaction {
      ..tx,
      validity_range: interval.between(day - 1, day + 299),
      outputs: [next],
    },
  )
}

test guard_checks_bps_against_real_inventory() {
  let base = guard_state()
  let current = VaultDatum {
    ..base,
    policy: VaultPolicy { ..base.policy, max_trade_lovelace: 130_000_000 },
  }
  let (intent, tx) = guard_tx(current, observation(), 125_000_000)
  preview(intent, tx)
}

test guard_rejects_one_atom_above_relative_limit() fail {
  let base = guard_state()
  let current = VaultDatum {
    ..base,
    policy: VaultPolicy { ..base.policy, max_trade_lovelace: 130_000_000 },
  }
  let (intent, tx) = guard_tx(current, observation(), 125_000_001)
  preview(intent, tx)
}

test valid_preview_without_escrow_cannot_spend_vault() fail {
  let current = guard_state()
  let (intent, tx) = guard_tx(current, observation(), 120_000_000)
  if preview(intent, tx) {
    vault.vault.spend(seed, settings_policy, settings_token_name, Some(current), SubmitRebalance(intent), own_ref, tx)
  } else {
    True
  }
}

test policy_update_cannot_erase_cooldown_history() fail {
  let current = VaultDatum {
    ..funded_state(),
    last_execution_end_ms: Some(300),
  }
  let next = VaultDatum {
    ..enrolled(advance(current)),
    last_execution_end_ms: None,
  }
  admin_spend(current, UpdatePolicy, admin_tx(current, next))
}

test token_offer_uses_ceil_charge_and_floor_capital_without_summing_assets() {
  let forward = observation()
  let price = OracleDatum {
    ..forward,
    offer: forward.ask,
    ask: forward.offer,
    offer_decimals: 2,
    ask_decimals: 6,
    numerator: 250,
    denominator: 163,
  }
  let balance = assets.from_lovelace(500_000_000)
    |> assets.add(token_policy, "test", 1)
  oracle.ceil_quote(1, price, 0) == 15_338 && oracle.offer_capital_lovelace(
    balance,
    price,
  ) == 15_337
}

fn open_order() -> (VaultDatum, VaultDatum, RebalanceIntent, Transaction) {
  let base = guard_state()
  let current = VaultDatum {
    ..base,
    policy: VaultPolicy {
      ..base.policy,
      adapter_script: adapter,
      order_script,
    },
  }
  let (intent, tx) = guard_tx(current, observation(), 120_000_000)
  let order = PendingOrder {
    order_id: escrow.order_id(own_ref, current.nonce),
    asset_in: intent.offer,
    amount_in: 120_000_000,
    expected_min_out: 77_457_600,
    deadline: intent.order_expires_at_ms,
    nonce: current.nonce,
    oracle_sequence: 0,
    batcher_fee_lovelace: 700_000,
    order_deposit_lovelace: 2_000_000,
  }
  let adapter_addr = address.from_script(adapter)
  let order_datum = MinswapOrderDatum {
    canceller: Signature(owner),
    refund_receiver: adapter_addr,
    refund_receiver_datum: OrderNoDatum,
    success_receiver: adapter_addr,
    success_receiver_datum: OrderNoDatum,
    lp_asset: AssetId { policy: lp_policy, name: "LP" },
    step: SwapExactIn {
      a_to_b_direction: True,
      swap_amount: SpecificAmount(order.amount_in),
      minimum_receive: order.expected_min_out,
      killable: False,
    },
    max_batcher_fee: order.batcher_fee_lovelace,
    expiry_setting_opt: Some((order.deadline, 0)),
  }
  let order_output = Output {
    address: address.from_script(order_script),
    value: escrow.locked_value(order),
    datum: InlineDatum(order_datum),
    reference_script: None,
  }
  expect [continuation] = tx.outputs
  expect InlineDatum(raw) = continuation.datum
  expect preview_datum: VaultDatum = raw
  let next = VaultDatum { ..preview_datum, status: PendingRebalance(order) }
  let fee_and_deposit =
    order.batcher_fee_lovelace + order.order_deposit_lovelace
  (
    current,
    next,
    intent,
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..continuation,
          value: assets.add(continuation.value, #"", #"", -fee_and_deposit),
          datum: InlineDatum(next),
        },
        order_output,
      ],
      mint: assets.zero,
    },
  )
}

fn resolve_order(cancel: Bool, revoked: Bool) -> (VaultDatum, Transaction) {
  let (_, pending, _, submitted) = open_order()
  expect [vault_output, order_utxo] = submitted.outputs
  let current = if revoked {
    VaultDatum {
      ..pending,
      agent: None,
      nonce: pending.nonce + 1,
      policy_version: pending.policy_version + 1,
    }
  } else {
    pending
  }
  expect PendingRebalance(order) = current.status
  let adapter_utxo = Output {
    address: address.from_script(adapter),
    value: assets.from_lovelace(order.order_deposit_lovelace)
      |> assets.add(token_policy, "test", order.expected_min_out),
    datum: NoDatum,
    reference_script: None,
  }
  let locked_input = if cancel {
    order_utxo
  } else {
    adapter_utxo
  }
  let deposit = assets.add(
    vault_output.value,
    #"",
    #"",
    order.order_deposit_lovelace,
  )
  let continuation = Output {
    ..vault_output,
    datum: InlineDatum(
      VaultDatum { ..current, status: Idle, nonce: current.nonce + 1 },
    ),
    value: if cancel {
      assets.add(deposit, #"", #"", order.amount_in)
    } else {
      assets.add(deposit, token_policy, "test", order.expected_min_out)
    },
  }
  let vault_redeemer: Data = if cancel {
    CancelRebalance
  } else {
    SettleRebalance
  }
  let adapter_redeemer: Data = if cancel {
    CancelOrder
  } else {
    SettleOrder
  }
  (
    current,
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: own_ref,
          output: Output { ..vault_output, datum: InlineDatum(current) },
        },
        Input { output_reference: escrow_ref, output: locked_input },
      ],
      outputs: [continuation],
      extra_signatories: if cancel {
        [owner]
      } else {
        []
      },
      validity_range: if cancel {
        interval.between(2000, 2499)
      } else {
        interval.between(1500, 1999)
      },
      redeemers: [
        Pair(Spend(own_ref), vault_redeemer),
        Pair(Spend(escrow_ref), adapter_redeemer),
      ],
      mint: assets.zero,
    },
  )
}

test escrow_valid_submit_at_exact_minimum_then_settle() {
  let (current, _, intent, submit) = open_order()
  let (pending, settle) = resolve_order(False, False)
  admin_spend(current, SubmitRebalance(intent), submit) && admin_spend(
    pending,
    SettleRebalance,
    settle,
  ) && minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    settle,
  )
}

test escrow_submit_rejects_m02c_slippage_regression() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  expect InlineDatum(raw) = continuation.datum
  expect next: VaultDatum = raw
  expect PendingRebalance(old_order) = next.status
  let bad = PendingOrder { ..old_order, expected_min_out: 77_220_000 }
  let bad_datum = MinswapOrderDatum {
    ..old,
    step: SwapExactIn {
      a_to_b_direction: True,
      swap_amount: SpecificAmount(bad.amount_in),
      minimum_receive: 77_220_000,
      killable: False,
    },
  }
  admin_spend(
    current,
    SubmitRebalance(RebalanceIntent { ..intent, min_out_atoms: 77_220_000 }),
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..continuation,
          datum: InlineDatum(
            VaultDatum { ..next, status: PendingRebalance(bad) },
          ),
        },
        Output { ..locked, datum: InlineDatum(bad_datum) },
      ],
    },
  )
}

test escrow_submit_rejects_wrong_receiver_and_canceller() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let fake = MinswapOrderDatum {
    ..old,
    success_receiver: address.from_script(stranger),
    canceller: WithdrawScript(stranger),
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [continuation, Output { ..locked, datum: InlineDatum(fake) }],
    },
  )
}

test escrow_submit_rejects_extra_script_output() fail {
  let (current, _, intent, tx) = open_order()
  let extra = Output {
    address: address.from_script(stranger),
    value: assets.from_lovelace(1_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction { ..tx, outputs: [extra, ..tx.outputs] },
  )
}

test escrow_settle_rejects_order_script_input_without_adapter() fail {
  let (current, tx) = resolve_order(False, False)
  let (_, _, _, submitted) = open_order()
  expect [_, order_utxo] = submitted.outputs
  expect [vault_input, _] = tx.inputs
  admin_spend(
    current,
    SettleRebalance,
    Transaction {
      ..tx,
      inputs: [
        vault_input,
        Input { output_reference: escrow_ref, output: order_utxo },
      ],
    },
  )
}

test escrow_settle_rejects_partial_or_diverted_return() fail {
  let (current, tx) = resolve_order(False, False)
  expect [output] = tx.outputs
  let short = Output {
    ..output,
    value: assets.add(output.value, token_policy, "test", -1),
  }
  admin_spend(
    current,
    SettleRebalance,
    Transaction {
      ..tx,
      outputs: [
        short,
        key_output(stranger, assets.from_asset(token_policy, "test", 1)),
      ],
    },
  )
}

test escrow_settle_rejects_thread_nft_missing_or_duplicate() fail {
  let (current, tx) = resolve_order(False, False)
  expect [output] = tx.outputs
  let duplicate = Output {
    ..output,
    value: assets.add(output.value, policy, vault.thread_name(seed), 1),
  }
  admin_spend(
    current,
    SettleRebalance,
    Transaction { ..tx, outputs: [duplicate] },
  )
}

test escrow_settle_rejects_thread_diversion() fail {
  let (current, tx) = resolve_order(False, False)
  expect [output] = tx.outputs
  let empty = Output {
    ..output,
    value: assets.add(output.value, policy, vault.thread_name(seed), -1),
  }
  admin_spend(
    current,
    SettleRebalance,
    Transaction {
      ..tx,
      outputs: [
        empty,
        key_output(
          stranger,
          assets.from_asset(policy, vault.thread_name(seed), 1),
        ),
      ],
    },
  )
}

test escrow_settle_cannot_replay_after_return_to_idle() fail {
  let (current, tx) = resolve_order(False, False)
  expect [vault_input, locked] = tx.inputs
  let idle = VaultDatum { ..current, status: Idle, nonce: current.nonce + 1 }
  let output = Output { ..vault_input.output, datum: InlineDatum(idle) }
  admin_spend(
    idle,
    SettleRebalance,
    Transaction { ..tx, inputs: [Input { ..vault_input, output }, locked] },
  )
}

test escrow_revoke_pending_keeps_order_and_owner_can_cancel_after_deadline() {
  let (_, pending, _, submitted) = open_order()
  expect [vault_output, _] = submitted.outputs
  let revoked = VaultDatum { ..advance(pending), agent: None }
  let revoke = Transaction {
    ..placeholder,
    extra_signatories: [owner],
    inputs: [Input { output_reference: own_ref, output: vault_output }],
    outputs: [Output { ..vault_output, datum: InlineDatum(revoked) }],
  }
  let (current, cancel) = resolve_order(True, True)
  admin_spend(pending, RevokeAgent, revoke) && current == revoked && admin_spend(
    current,
    CancelRebalance,
    cancel,
  )
}

test escrow_cancel_rejects_premature_window_without_owner() fail {
  let (current, tx) = resolve_order(True, True)
  admin_spend(
    current,
    CancelRebalance,
    Transaction {
      ..tx,
      extra_signatories: [],
      validity_range: interval.between(1999, 2499),
    },
  )
}

test escrow_cancel_rejects_agent_before_deadline() fail {
  let (current, tx) = resolve_order(True, False)
  admin_spend(
    current,
    CancelRebalance,
    Transaction {
      ..tx,
      extra_signatories: [stranger],
      validity_range: interval.between(1500, 1999),
    },
  )
}

test escrow_cancel_cannot_reset_daily_budget_or_cooldown() fail {
  let (current, tx) = resolve_order(True, True)
  expect [output] = tx.outputs
  expect InlineDatum(raw) = output.datum
  expect next: VaultDatum = raw
  let reset = VaultDatum {
    ..next,
    last_execution_end_ms: None,
    trades_used: 0,
    lovelace_used: 0,
  }
  admin_spend(
    current,
    CancelRebalance,
    Transaction {
      ..tx,
      outputs: [Output { ..output, datum: InlineDatum(reset) }],
    },
  )
}

test escrow_cancel_cannot_change_policy() fail {
  let (current, tx) = resolve_order(True, True)
  expect [output] = tx.outputs
  expect InlineDatum(raw) = output.datum
  expect next: VaultDatum = raw
  let changed = VaultDatum {
    ..next,
    policy: VaultPolicy { ..next.policy, max_trade_bps: 10_000 },
  }
  admin_spend(
    current,
    CancelRebalance,
    Transaction {
      ..tx,
      outputs: [Output { ..output, datum: InlineDatum(changed) }],
    },
  )
}

test escrow_order_id_matches_deterministic_vector() {
  escrow.order_id(own_ref, 0) == #"da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994"
}

test escrow_rejects_output_funded_by_vault_to_arbitrary_key() fail {
  let (current, _, intent, tx) = open_order()
  let diverted = key_output(stranger, assets.from_lovelace(1_000_000))
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction { ..tx, outputs: [diverted, ..tx.outputs] },
  )
}

test escrow_submit_cannot_create_two_orders() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction { ..tx, outputs: [continuation, locked, locked] },
  )
}

test escrow_settle_on_time_with_valid_proceeds() {
  let (current, tx) = resolve_order(False, False)
  admin_spend(
    current,
    SettleRebalance,
    Transaction { ..tx, validity_range: interval.between(1500, 1999) },
  )
}

test escrow_settle_succeeds_after_deadline_with_valid_proceeds() {
  let (current, tx) = resolve_order(False, False)
  admin_spend(
    current,
    SettleRebalance,
    Transaction { ..tx, validity_range: interval.between(2000, 2499) },
  ) && minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    Transaction { ..tx, validity_range: interval.between(2000, 2499) },
  )
}

test escrow_cancel_succeeds_after_deadline_with_asset_in_refund() {
  let (current, tx) = resolve_order(True, False)
  admin_spend(
    current,
    CancelRebalance,
    Transaction {
      ..tx,
      extra_signatories: [],
      validity_range: interval.between(2000, 2499),
    },
  )
}

test escrow_settle_after_deadline_rejects_insufficient_proceeds() fail {
  let (current, tx) = resolve_order(False, False)
  expect [output] = tx.outputs
  let short = Output {
    ..output,
    value: assets.add(output.value, token_policy, "test", -1),
  }
  admin_spend(
    current,
    SettleRebalance,
    Transaction {
      ..tx,
      outputs: [short],
      validity_range: interval.between(2000, 2499),
    },
  )
}

test escrow_settle_rejects_received_amount_one_atom_short() fail {
  let (current, tx) = resolve_order(False, False)
  expect [output] = tx.outputs
  let short = Output {
    ..output,
    value: assets.add(output.value, token_policy, "test", -1),
  }
  admin_spend(current, SettleRebalance, Transaction { ..tx, outputs: [short] })
}

test escrow_cancel_rejects_refund_short_by_one_lovelace() fail {
  let (current, tx) = resolve_order(True, True)
  expect [output] = tx.outputs
  let short = Output { ..output, value: assets.add(output.value, #"", #"", -1) }
  admin_spend(current, CancelRebalance, Transaction { ..tx, outputs: [short] })
}

test escrow_second_cancel_does_not_restore_daily_capacity() {
  let (base, tx) = resolve_order(True, True)
  let current = VaultDatum {
    ..base,
    trades_used: 2,
    lovelace_used: 121_000_000,
    policy: VaultPolicy { ..base.policy, max_trades_per_day: 2 },
  }
  expect [vault_input, order_input] = tx.inputs
  expect [out] = tx.outputs
  let next = VaultDatum { ..current, status: Idle, nonce: current.nonce + 1 }
  let cancel = Transaction {
    ..tx,
    inputs: [
      Input {
        ..vault_input,
        output: Output { ..vault_input.output, datum: InlineDatum(current) },
      },
      order_input,
    ],
    outputs: [Output { ..out, datum: InlineDatum(next) }],
  }
  let reapproved = enrolled(next)
  let later = interval.between(62_000, 62_499)
  admin_spend(current, CancelRebalance, cancel) && accounting.quote_charge(
    reapproved,
    later,
    reapproved.last_execution_end_ms,
    1_000_000,
    500_000_000,
  ) == None && accounting.quote_charge(
    VaultDatum { ..reapproved, trades_used: 0 },
    later,
    reapproved.last_execution_end_ms,
    1_000_000,
    500_000_000,
  ) == Some((0, 1, 122_000_000))
}

test escrow_settle_rejects_third_party_pool_script_input() fail {
  let (current, tx) = resolve_order(False, False)
  expect [_, locked] = tx.inputs
  let pool = Input {
    output_reference: seed,
    output: Output {
      ..locked.output,
      address: address.from_script(stranger),
      value: assets.from_lovelace(20_000_000),
    },
  }
  admin_spend(
    current,
    SettleRebalance,
    Transaction { ..tx, inputs: [pool, ..tx.inputs] },
  )
}

test owner_recovery_and_cancel_reconcile_the_pending_offer() {
  let (_, pending, _, submitted) = open_order()
  expect [vault_output, _] = submitted.outputs
  let recovered = VaultDatum { ..advance(pending), agent: None }
  let withdrawal = assets.from_lovelace(1_000_000)
  let reduced = Output {
    ..vault_output,
    value: assets.difference(vault_output.value, withdrawal),
    datum: InlineDatum(recovered),
  }
  let emergency = Transaction {
    ..placeholder,
    extra_signatories: [owner],
    inputs: [Input { output_reference: own_ref, output: vault_output }],
    outputs: [reduced, key_output(owner, withdrawal)],
  }
  let (current, refund) = resolve_order(True, True)
  expect [vault_input, order] = refund.inputs
  expect [restored] = refund.outputs
  let cancel = Transaction {
    ..refund,
    inputs: [Input { ..vault_input, output: reduced }, order],
    outputs: [
      Output {
        ..restored,
        value: assets.difference(restored.value, withdrawal),
      },
    ],
  }
  current == recovered && admin_spend(pending, EmergencyWithdraw, emergency) && admin_spend(
    recovered,
    CancelRebalance,
    cancel,
  )
}

test submit_rejects_zero_batcher_fee() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  expect InlineDatum(raw) = continuation.datum
  expect next: VaultDatum = raw
  expect PendingRebalance(old_order) = next.status
  let bad = PendingOrder { ..old_order, batcher_fee_lovelace: 0 }
  let bad_datum = MinswapOrderDatum { ..old, max_batcher_fee: 0 }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..continuation,
          value: assets.add(
            continuation.value,
            #"",
            #"",
            old_order.batcher_fee_lovelace,
          ),
          datum: InlineDatum(
            VaultDatum { ..next, status: PendingRebalance(bad) },
          ),
        },
        Output {
          ..locked,
          value: escrow.locked_value(bad),
          datum: InlineDatum(bad_datum),
        },
      ],
    },
  )
}

test submit_rejects_batcher_fee_above_policy_cap() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  expect InlineDatum(raw) = continuation.datum
  expect next: VaultDatum = raw
  expect PendingRebalance(old_order) = next.status
  let bad_fee = current.policy.max_batcher_fee_lovelace + 1
  let bad = PendingOrder { ..old_order, batcher_fee_lovelace: bad_fee }
  let bad_datum = MinswapOrderDatum { ..old, max_batcher_fee: bad_fee }
  let delta = bad_fee - old_order.batcher_fee_lovelace
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..continuation,
          value: assets.add(continuation.value, #"", #"", -delta),
          datum: InlineDatum(
            VaultDatum { ..next, status: PendingRebalance(bad) },
          ),
        },
        Output {
          ..locked,
          value: escrow.locked_value(bad),
          datum: InlineDatum(bad_datum),
        },
      ],
    },
  )
}

test submit_rejects_batcher_fee_above_settings_global_cap() fail {
  let (current, _, intent, tx) = open_order()
  expect [oracle_ref_in, _] = tx.reference_inputs
  let tight_settings = VaultSettings {
    ..default_settings(),
    global_max_batcher_fee_lovelace: 600_000,
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      reference_inputs: [
        oracle_ref_in,
        Input {
          output_reference: settings_ref,
          output: settings_output(tight_settings),
        },
      ],
    },
  )
}

test submit_rejects_when_protocol_paused() fail {
  let (current, _, intent, tx) = open_order()
  expect [oracle_ref_in, _] = tx.reference_inputs
  let paused = VaultSettings { ..default_settings(), pause_protocol: True }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      reference_inputs: [
        oracle_ref_in,
        Input {
          output_reference: settings_ref,
          output: settings_output(paused),
        },
      ],
    },
  )
}

test submit_rejects_receiver_outside_minswap_adapter() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let fake = MinswapOrderDatum {
    ..old,
    success_receiver: address.from_verification_key(stranger),
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [continuation, Output { ..locked, datum: InlineDatum(fake) }],
    },
  )
}

test submit_rejects_refund_receiver_outside_minswap_adapter() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let fake = MinswapOrderDatum {
    ..old,
    refund_receiver: address.from_script(stranger),
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [continuation, Output { ..locked, datum: InlineDatum(fake) }],
    },
  )
}

test submit_rejects_canceller_agent_pkh() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let fake = MinswapOrderDatum { ..old, canceller: Signature(stranger) }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [continuation, Output { ..locked, datum: InlineDatum(fake) }],
    },
  )
}

test submit_accepts_canceller_adapter() {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let valid = MinswapOrderDatum { ..old, canceller: SpendScript(adapter) }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [continuation, Output { ..locked, datum: InlineDatum(valid) }],
    },
  )
}

test submit_accepts_optional_staking_credentials_on_order_and_receivers() {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let old = escrow.read(locked)
  let staked_order_addr = address.Address {
    payment_credential: Script(order_script),
    stake_credential: Some(Inline(VerificationKey(owner))),
  }
  let staked_adapter_addr = address.Address {
    payment_credential: Script(adapter),
    stake_credential: Some(Inline(VerificationKey(owner))),
  }
  let staked_datum = MinswapOrderDatum {
    ..old,
    success_receiver: staked_adapter_addr,
    refund_receiver: staked_adapter_addr,
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      outputs: [
        continuation,
        Output {
          ..locked,
          address: staked_order_addr,
          datum: InlineDatum(staked_datum),
        },
      ],
    },
  )
}

test submit_rejects_unauthorized_order_script() fail {
  let (current, _, intent, tx) = open_order()
  expect [oracle_ref_in, _] = tx.reference_inputs
  let strict = VaultSettings {
    ..default_settings(),
    authorized_order_scripts: [],
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      reference_inputs: [
        oracle_ref_in,
        Input {
          output_reference: settings_ref,
          output: settings_output(strict),
        },
      ],
    },
  )
}

test submit_rejects_unauthorized_adapter_script() fail {
  let (current, _, intent, tx) = open_order()
  expect [oracle_ref_in, _] = tx.reference_inputs
  let strict = VaultSettings {
    ..default_settings(),
    authorized_adapter_scripts: [],
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction {
      ..tx,
      reference_inputs: [
        oracle_ref_in,
        Input {
          output_reference: settings_ref,
          output: settings_output(strict),
        },
      ],
    },
  )
}

test create_rejects_mandate_oracle_with_script_updater() fail {
  let base = datum()
  let bad = VaultDatum {
    ..base,
    policy: VaultPolicy {
      ..base.policy,
      oracle: OracleReference {
        ..base.policy.oracle,
        name: oracle.feed_name,
        updater: Script(stranger),
      },
    },
  }
  vault.vault.mint(
    seed,
    settings_policy,
    settings_token_name,
    CreateVault,
    policy,
    Transaction { ..create_tx(), outputs: [vault_output(bad)] },
  )
}

test submit_rejects_thread_nft_leaving_vault() fail {
  let (current, _, intent, tx) = open_order()
  expect [continuation, locked] = tx.outputs
  let diverted_cont = Output {
    ..continuation,
    value: assets.add(continuation.value, policy, vault.thread_name(seed), -1),
  }
  let diverted_order = Output {
    ..locked,
    value: assets.add(locked.value, policy, vault.thread_name(seed), 1),
  }
  admin_spend(
    current,
    SubmitRebalance(intent),
    Transaction { ..tx, outputs: [diverted_cont, diverted_order] },
  )
}

test guard_rejects_unregistered_oracle() fail {
  let (intent, tx) = guard_tx(guard_state(), observation(), 120_000_000)
  let empty_settings = VaultSettings {
    ..default_settings(),
    authorized_oracles: [],
  }
  execution.check(
    own_ref,
    policy,
    vault.thread_name(seed),
    intent,
    empty_settings,
    tx,
  )
}

test cancel_rebalance_keeper_after_deadline_even_when_agent_none() {
  let (current, tx) = resolve_order(True, True)
  let keeper_tx = Transaction { ..tx, extra_signatories: [] }
  current.agent == None && admin_spend(current, CancelRebalance, keeper_tx)
}

test cancel_rebalance_owner_before_deadline() {
  let (current, tx) = resolve_order(True, False)
  let early_owner_tx = Transaction {
    ..tx,
    extra_signatories: [owner],
    validity_range: interval.between(1500, 1999),
  }
  admin_spend(current, CancelRebalance, early_owner_tx)
}

test adapter_cancel_happy_path_with_vault() {
  let (current, tx) = resolve_order(True, True)
  expect [vault_input, _] = tx.inputs
  expect PendingRebalance(order) = current.status
  let adapter_utxo = Output {
    address: address.from_script(adapter),
    value: assets.from_lovelace(
      order.order_deposit_lovelace + order.amount_in,
    ),
    datum: NoDatum,
    reference_script: None,
  }
  let adapter_cancel_tx = Transaction {
    ..tx,
    inputs: [
      vault_input,
      Input { output_reference: escrow_ref, output: adapter_utxo },
    ],
    extra_signatories: [],
  }
  admin_spend(current, CancelRebalance, adapter_cancel_tx) && minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    CancelOrder,
    escrow_ref,
    adapter_cancel_tx,
  )
}

test adapter_rejects_spend_without_vault_redeemer() fail {
  let (_, tx) = resolve_order(False, False)
  let bad_tx = Transaction {
    ..tx,
    redeemers: [Pair(Spend(escrow_ref), { let d: Data = SettleOrder d })],
  }
  minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    bad_tx,
  )
}

test adapter_rejects_output_remaining_at_adapter() fail {
  let (_, tx) = resolve_order(False, False)
  let lingering = Output {
    address: address.from_script(adapter),
    value: assets.from_lovelace(2_000_000),
    datum: NoDatum,
    reference_script: None,
  }
  minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    Transaction { ..tx, outputs: [lingering, ..tx.outputs] },
  )
}

test settle_rejects_keeper_pocketing_excess_adapter_lovelace() fail {
  let (current, tx) = resolve_order(False, False)
  expect [vault_input, adapter_input] = tx.inputs
  let bloated_adapter = Input {
    ..adapter_input,
    output: Output {
      ..adapter_input.output,
      value: assets.add(adapter_input.output.value, #"", #"", 500_000),
    },
  }
  let keeper_in = Input {
    output_reference: seed,
    output: key_output(stranger, assets.from_lovelace(2_000_000)),
  }
  let keeper_sweep = key_output(stranger, assets.from_lovelace(2_500_000))
  admin_spend(
    current,
    SettleRebalance,
    Transaction {
      ..tx,
      inputs: [vault_input, bloated_adapter, keeper_in],
      outputs: [keeper_sweep, ..tx.outputs],
    },
  )
}

test adapter_rejects_keeper_pocketing_excess_adapter_lovelace() fail {
  let (_, tx) = resolve_order(False, False)
  expect [vault_input, adapter_input] = tx.inputs
  let bloated_adapter = Input {
    ..adapter_input,
    output: Output {
      ..adapter_input.output,
      value: assets.add(adapter_input.output.value, #"", #"", 500_000),
    },
  }
  minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    Transaction { ..tx, inputs: [vault_input, bloated_adapter] },
  )
}

test settle_succeeds_when_excess_adapter_lovelace_returned_to_vault() {
  let (current, tx) = resolve_order(False, False)
  expect [vault_input, adapter_input] = tx.inputs
  expect [vault_out] = tx.outputs
  let bloated_adapter = Input {
    ..adapter_input,
    output: Output {
      ..adapter_input.output,
      value: assets.add(adapter_input.output.value, #"", #"", 500_000),
    },
  }
  let enriched_vault_out = Output {
    ..vault_out,
    value: assets.add(vault_out.value, #"", #"", 500_000),
  }
  let good_tx = Transaction {
    ..tx,
    inputs: [vault_input, bloated_adapter],
    outputs: [enriched_vault_out],
  }
  admin_spend(current, SettleRebalance, good_tx) && minswap_v2_adapter.minswap_v2_adapter.spend(
    policy,
    vault.thread_name(seed),
    None,
    SettleOrder,
    escrow_ref,
    good_tx,
  )
}

// --- Charli3 Native Oracle Tests (Task 4) ---

fn charli3_direct_datum(price: Int, created_ms: Int, expiry_ms: Int) -> Data {
  let price_map: Pairs<Int, Int> = [
    Pair(0, price),
    Pair(1, created_ms),
    Pair(2, expiry_ms),
  ]
  let raw_map: Data = price_map
  builtin.constr_data(0, [raw_map])
}

fn charli3_wrapped_datum(price: Int, created_ms: Int, expiry_ms: Int) -> Data {
  let price_map: Pairs<Int, Int> = [
    Pair(0, price),
    Pair(1, created_ms),
    Pair(2, expiry_ms),
  ]
  let raw_map: Data = price_map
  let inner = builtin.constr_data(2, [raw_map])
  builtin.constr_data(0, [inner])
}

fn charli3_policy_cfg() -> VaultPolicy {
  let base = guard_state().policy
  VaultPolicy {
    ..base,
    oracle: OracleReference {
      policy: charli3_policy,
      name: "OracleFeed",
      script: charli3_script,
      updater: Script(charli3_script),
      offer: AssetId { policy: #"", name: #"" },
      ask: AssetId { policy: token_policy, name: "test" },
      offer_decimals: 6,
      ask_decimals: 6,
    },
  }
}

fn charli3_tx(raw_datum: Data, start_ms: Int, end_ms: Int) -> Transaction {
  Transaction {
    ..placeholder,
    reference_inputs: [
      Input {
        output_reference: seed,
        output: Output {
          address: address.from_script(charli3_script),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(charli3_policy, "OracleFeed", 1),
          datum: InlineDatum(raw_datum),
          reference_script: None,
        },
      },
      Input {
        output_reference: settings_ref,
        output: settings_output(default_settings()),
      },
    ],
    validity_range: interval.between(start_ms, end_ms),
  }
}

test charli3_valid_direct_feed_and_m01_slippage_check() {
  // 0.652000 USD per ADA scaled by 10^6 -> 652_000 / 1_000_000 = 163 / 250
  // max_oracle_age_ms = 800 -> end - 1 - created_ms = 1_999 - 1_300 = 699 <= 800
  let raw = charli3_direct_datum(652_000, 1_300, 10_000)
  let price = oracle.fresh_price(
    charli3_policy_cfg(),
    default_settings(),
    seed,
    1_300,
    charli3_tx(raw, 1_500, 1_999),
  )
  // M01 slippage check: 120 ADA * 0.652 * (1 - 0.01) = 77.4576 -> 77_457_600 atoms
  price.numerator == 163 && price.denominator == 250 && oracle.ceil_quote(
    120_000_000,
    price,
    100,
  ) == 77_457_600
}

test charli3_valid_wrapped_preprod_feed() {
  let raw = charli3_wrapped_datum(652_000, 1_300, 10_000)
  let price = oracle.fresh_price(
    charli3_policy_cfg(),
    default_settings(),
    seed,
    1_300,
    charli3_tx(raw, 1_500, 1_999),
  )
  price.numerator == 163 && price.denominator == 250 && oracle.ceil_quote(
    120_000_000,
    price,
    100,
  ) == 77_457_600
}

test charli3_rejects_expired_feed() fail {
  // validity_range [1500, 1999] -> exclusive end = 2000 > expiry_ms 1999
  let raw = charli3_wrapped_datum(652_000, 1_300, 1_999)
  oracle.fresh_price(
    charli3_policy_cfg(),
    default_settings(),
    seed,
    1_300,
    charli3_tx(raw, 1_500, 1_999),
  ).numerator > 0
}

test charli3_rejects_stale_feed() fail {
  // max_oracle_age_ms = 800; end - 1 - created_ms = 1_999 - 1_000 = 999 > 800
  let raw = charli3_wrapped_datum(652_000, 1_000, 10_000)
  oracle.fresh_price(
    charli3_policy_cfg(),
    default_settings(),
    seed,
    1_000,
    charli3_tx(raw, 1_500, 1_999),
  ).numerator > 0
}

test charli3_m01_slippage_accepts_exact_minimum_in_guard() {
  let base = guard_state()
  let current = VaultDatum { ..base, policy: charli3_policy_cfg() }
  let raw = charli3_wrapped_datum(652_000, 400, 10_000)
  let (base_intent, base_tx) = guard_tx(current, observation(), 120_000_000)
  let intent = RebalanceIntent {
    ..base_intent,
    oracle_sequence: 400,
    min_out_atoms: 77_457_600,
  }
  let c3_ref = Input {
    output_reference: seed,
    output: Output {
      address: address.from_script(charli3_script),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(charli3_policy, "OracleFeed", 1),
      datum: InlineDatum(raw),
      reference_script: None,
    },
  }
  expect [_, settings_in] = base_tx.reference_inputs
  execution.check(
    own_ref,
    policy,
    vault.thread_name(seed),
    intent,
    default_settings(),
    Transaction { ..base_tx, reference_inputs: [c3_ref, settings_in] },
  )
}

test charli3_m01_slippage_rejects_one_atom_below_minimum_in_guard() fail {
  let base = guard_state()
  let current = VaultDatum { ..base, policy: charli3_policy_cfg() }
  let raw = charli3_wrapped_datum(652_000, 400, 10_000)
  let (base_intent, base_tx) = guard_tx(current, observation(), 120_000_000)
  let intent = RebalanceIntent {
    ..base_intent,
    oracle_sequence: 400,
    min_out_atoms: 77_457_599,
  }
  let c3_ref = Input {
    output_reference: seed,
    output: Output {
      address: address.from_script(charli3_script),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(charli3_policy, "OracleFeed", 1),
      datum: InlineDatum(raw),
      reference_script: None,
    },
  }
  expect [_, settings_in] = base_tx.reference_inputs
  execution.check(
    own_ref,
    policy,
    vault.thread_name(seed),
    intent,
    default_settings(),
    Transaction { ..base_tx, reference_inputs: [c3_ref, settings_in] },
  )
}


