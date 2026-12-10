use aiken/interval
use cardano/address.{VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use vault
use vault/model.{
  AssetId, BurnVault, CloseVault, CreateVault, Deposit, Idle, OracleReference,
  PendingOrder, PendingRebalance, RevokeAgent, VaultDatum, VaultPolicy,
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
    version: 1,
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
      outputs: [vault_output(VaultDatum { ..datum(), version: 2 })],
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
  vault.vault.spend(seed, Some(datum()), RevokeAgent, own_ref, deposit_tx())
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
