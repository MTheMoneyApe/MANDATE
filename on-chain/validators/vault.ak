use aiken/builtin
use aiken/collection/list
use aiken/crypto.{blake2b_256}
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use vault/accounting
use vault/escrow
use vault/model.{
  AgentKey, AssetId, BurnVault, CancelRebalance, CloseVault, CreateVault,
  Deposit, EmergencyWithdraw, Idle, RevokeAgent, SettleRebalance,
  SubmitRebalance, ThreadAction, UpdatePolicy, VaultAction, VaultDatum,
  VaultPolicy,
}
use vault/settings

type ThreadIdentity {
  domain: ByteArray,
  seed: OutputReference,
}

pub fn thread_name(seed: OutputReference) -> AssetName {
  blake2b_256(
    builtin.serialise_data(ThreadIdentity { domain: "MANDATE_THREAD_V1", seed }),
  )
}

fn key_controlled(address: Address) -> Bool {
  expect VerificationKey(hash) = address.payment_credential
  and {
    builtin.length_of_bytearray(hash) == 28,
    when address.stake_credential is {
      None -> True
      Some(Inline(credential)) ->
        when credential is {
          VerificationKey(key) -> builtin.length_of_bytearray(key) == 28
          Script(script) -> builtin.length_of_bytearray(script) == 28
        }
      _ -> False
    },
  }
}

fn is_ada(asset: AssetId) -> Bool {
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

fn valid_policy(policy: VaultPolicy, own_policy: PolicyId) -> Bool {
  let oracle_cfg = policy.oracle
  let updater_ok = if oracle_cfg.name == settings.mandate_oracle_name {
    when oracle_cfg.updater is {
      VerificationKey(hash) ->
        builtin.length_of_bytearray(hash) == 28 && oracle_cfg.policy == oracle_cfg.script
      Script(_) -> False
    }
  } else {
    when oracle_cfg.updater is {
      VerificationKey(hash) -> builtin.length_of_bytearray(hash) == 28
      Script(hash) -> builtin.length_of_bytearray(hash) == 28
    }
  }
  and {
    builtin.length_of_bytearray(oracle_cfg.policy) == 28,
    builtin.length_of_bytearray(oracle_cfg.name) <= 32,
    builtin.length_of_bytearray(oracle_cfg.script) == 28,
    updater_ok,
    builtin.length_of_bytearray(policy.adapter_script) == 28,
    builtin.length_of_bytearray(policy.order_script) == 28,
    oracle_cfg.policy != own_policy,
    policy.adapter_script != own_policy,
    policy.order_script != own_policy,
    policy.order_script != policy.adapter_script,
    policy.order_script != oracle_cfg.offer.policy,
    policy.order_script != oracle_cfg.ask.policy,
    policy.adapter_script != oracle_cfg.offer.policy,
    policy.adapter_script != oracle_cfg.ask.policy,
    valid_asset(oracle_cfg.offer, oracle_cfg.offer_decimals),
    valid_asset(oracle_cfg.ask, oracle_cfg.ask_decimals),
    is_ada(oracle_cfg.offer) != is_ada(oracle_cfg.ask),
    oracle_cfg.offer.policy != own_policy,
    oracle_cfg.ask.policy != own_policy,
    policy.max_oracle_age_ms > 0,
    policy.max_validity_ms > 0,
    policy.max_order_lifetime_ms > 0,
    policy.max_slippage_bps >= 0 && policy.max_slippage_bps < 10_000,
    policy.max_trades_per_day > 0,
    policy.max_trade_lovelace > 0,
    policy.max_daily_lovelace >= policy.max_trade_lovelace,
    policy.max_batcher_fee_lovelace >= 0,
    policy.max_order_deposit_lovelace >= 0,
    policy.min_vault_lovelace > 0,
    policy.max_trade_bps > 0 && policy.max_trade_bps <= 10_000,
    policy.cooldown_ms >= 0,
  }
}

fn plain_transaction(tx: Transaction) -> Bool {
  tx.certificates == [] && tx.withdrawals == [] && tx.votes == [] && tx.proposal_procedures == [] && tx.treasury_donation == None
}

fn outputs_at_vault(tx: Transaction, policy: PolicyId) -> List<Output> {
  list.filter(
    tx.outputs,
    fn(output) { output.address.payment_credential == Script(policy) },
  )
}

fn only_key_inputs(inputs: List<Input>, policy: PolicyId) -> Bool {
  list.all(
    inputs,
    fn(input) {
      key_controlled(input.output.address) && no_thread(input.output, policy)
    },
  )
}

fn no_thread(output: Output, policy: PolicyId) -> Bool {
  assets.restricted_to(output.value, [policy]) == assets.zero
}

fn no_external_thread(tx: Transaction, policy: PolicyId) -> Bool {
  list.all(
    tx.outputs,
    fn(output) {
      output.address.payment_credential == Script(policy) || no_thread(
        output,
        policy,
      )
    },
  )
}

fn read_vault(output: Output, policy: PolicyId, name: AssetName) -> VaultDatum {
  expect output.address == address.from_script(policy)
  expect output.reference_script == None
  expect
    assets.restricted_to(output.value, [policy]) == assets.from_asset(
      policy,
      name,
      1,
    )
  expect InlineDatum(raw) = output.datum
  expect datum: VaultDatum = raw
  expect datum.version == 4
  datum
}

fn holds_allowed_assets(
  value: Assets,
  policy: VaultPolicy,
  own_policy: PolicyId,
) -> Bool {
  let pair = policy.oracle
  list.all(
    assets.flatten(value),
    fn(asset) {
      let (currency, name, quantity) = asset
      let id = AssetId { policy: currency, name }
      quantity > 0 && (
        currency == own_policy || id == pair.offer || id == pair.ask
      )
    },
  )
}

fn check_create(
  seed: OutputReference,
  policy: PolicyId,
  name: AssetName,
  tx: Transaction,
) -> Bool {
  expect [output] = outputs_at_vault(tx, policy)
  let current = read_vault(output, policy, name)
  expect VerificationKey(owner) = current.owner
  expect Some((start, end)) = accounting.finite_window(
    tx.validity_range,
    current.policy.max_validity_ms,
  )
  and {
    plain_transaction(tx),
    only_key_inputs(tx.inputs, policy),
    no_external_thread(tx, policy),
    list.any(tx.inputs, fn(input) { input.output_reference == seed }),
    tx.mint == assets.from_asset(policy, name, 1),
    list.has(tx.extra_signatories, owner),
    builtin.length_of_bytearray(owner) == 28,
    key_controlled(current.payout),
    valid_policy(current.policy, policy),
    holds_allowed_assets(output.value, current.policy, policy),
    assets.lovelace_of(output.value) >= current.policy.min_vault_lovelace,
    current.policy_version == 0 && current.last_execution_end_ms == None,
    current.status == Idle && current.nonce == 0,
    current.trades_used == 0 && current.lovelace_used == 0,
    current.budget_day == accounting.utc_day(start),
    when current.agent is {
      None -> True
      Some(AgentKey { key, valid_until_ms }) ->
        builtin.length_of_bytearray(key) == 28 && key != owner && valid_until_ms >= end
    },
  }
}

fn check_close(
  input: Input,
  current: VaultDatum,
  policy: PolicyId,
  name: AssetName,
  tx: Transaction,
) -> Bool {
  expect VerificationKey(owner) = current.owner
  let payout = assets.add(input.output.value, policy, name, -1)
  and {
    current.status == Idle,
    list.has(tx.extra_signatories, owner),
    tx.mint == assets.from_asset(policy, name, -1),
    outputs_at_vault(tx, policy) == [],
    list.any(
      tx.outputs,
      fn(output) { output.address == current.payout && output.value == payout },
    ),
  }
}

fn admin_continuation(
  current: VaultDatum,
  policy: PolicyId,
  name: AssetName,
  tx: Transaction,
) -> (Output, VaultDatum) {
  expect VerificationKey(owner) = current.owner
  expect list.has(tx.extra_signatories, owner)
  expect assets.is_zero(tx.mint)
  expect [output] = outputs_at_vault(tx, policy)
  (output, read_vault(output, policy, name))
}

fn update_agent_is_valid(
  current: VaultDatum,
  next: VaultDatum,
  tx: Transaction,
) -> Bool {
  if next.agent == current.agent {
    True
  } else {
    expect Some(AgentKey { key, valid_until_ms }) = next.agent
    expect VerificationKey(owner) = current.owner
    expect Some((_, end)) = accounting.finite_window(
      tx.validity_range,
      current.policy.max_validity_ms,
    )
    builtin.length_of_bytearray(key) == 28 && key != owner && valid_until_ms >= end
  }
}

fn check_spend(
  input: Input,
  current: VaultDatum,
  action: VaultAction,
  policy: PolicyId,
  name: AssetName,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  tx: Transaction,
) -> Bool {
  expect plain_transaction(tx) && no_external_thread(tx, policy)
  when action is {
    SubmitRebalance(intent) -> {
      let vault_settings =
        settings.read(tx, settings_policy, settings_token_name)
      escrow.submit(input, current, policy, name, intent, vault_settings, tx)
    }
    SettleRebalance -> escrow.resolve(input, current, policy, name, False, tx)
    CancelRebalance -> escrow.resolve(input, current, policy, name, True, tx)
    _ -> check_local(input, current, action, policy, name, tx)
  }
}

fn check_local(
  input: Input,
  current: VaultDatum,
  action: VaultAction,
  policy: PolicyId,
  name: AssetName,
  tx: Transaction,
) -> Bool {
  // Keep the payout obligation exclusive, even across vault instances with
  // different seed parameters and therefore different payment script hashes.
  expect
    only_key_inputs(
      list.filter(
        tx.inputs,
        fn(other) { other.output_reference != input.output_reference },
      ),
      policy,
    )
  when action is {
    Deposit -> {
      expect [output] = outputs_at_vault(tx, policy)
      let next = read_vault(output, policy, name)
      let added = assets.difference(output.value, input.output.value)
      and {
        current.status == Idle,
        tx.mint == assets.zero,
        next == VaultDatum { ..current, nonce: current.nonce + 1 },
        holds_allowed_assets(output.value, current.policy, policy),
        added != assets.zero,
        list.all(assets.flatten(added), fn(asset) { asset.3rd > 0 }),
      }
    }
    UpdatePolicy -> {
      let (output, next) = admin_continuation(current, policy, name, tx)
      and {
        current.status == Idle,
        next.policy != current.policy || next.agent != current.agent,
        next == VaultDatum {
          ..current,
          policy: next.policy,
          agent: next.agent,
          policy_version: current.policy_version + 1,
          nonce: current.nonce + 1,
        },
        valid_policy(next.policy, policy),
        update_agent_is_valid(current, next, tx),
        output.value == input.output.value,
        holds_allowed_assets(output.value, next.policy, policy),
        assets.lovelace_of(output.value) >= next.policy.min_vault_lovelace,
      }
    }
    RevokeAgent -> {
      let (output, next) = admin_continuation(current, policy, name, tx)
      output.value == input.output.value && next == VaultDatum {
        ..current,
        agent: None,
        policy_version: current.policy_version + 1,
        nonce: current.nonce + 1,
      }
    }
    EmergencyWithdraw -> {
      let (output, next) = admin_continuation(current, policy, name, tx)
      let recovered = assets.difference(input.output.value, output.value)
      and {
        next == VaultDatum {
          ..current,
          agent: None,
          policy_version: current.policy_version + 1,
          nonce: current.nonce + 1,
        },
        assets.lovelace_of(output.value) >= current.policy.min_vault_lovelace,
        !assets.is_zero(recovered),
        list.all(assets.flatten(recovered), fn(asset) { asset.3rd > 0 }),
        list.any(
          tx.outputs,
          fn(payout) {
            payout.address == current.payout && payout.value == recovered
          },
        ),
      }
    }
    CloseVault -> check_close(input, current, policy, name, tx)
    _ -> False
  }
}

validator vault(
  seed: OutputReference,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(action: ThreadAction, policy: PolicyId, tx: Transaction) {
    let name = thread_name(seed)
    when action is {
      CreateVault -> check_create(seed, policy, name, tx)
      BurnVault -> {
        expect [input] = list.filter(
          tx.inputs,
          fn(input) {
            input.output.address.payment_credential == Script(policy)
          },
        )
        let datum = read_vault(input.output, policy, name)
        check_spend(
          input,
          datum,
          CloseVault,
          policy,
          name,
          settings_policy,
          settings_token_name,
          tx,
        )
      }
    }
  }

  spend(
    datum: Option<VaultDatum>,
    action: VaultAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(input) = transaction.find_input(tx.inputs, own_ref)
    expect Script(policy) = input.output.address.payment_credential
    let name = thread_name(seed)
    let current = read_vault(input.output, policy, name)
    expect datum == Some(current)
    check_spend(
      input,
      current,
      action,
      policy,
      name,
      settings_policy,
      settings_token_name,
      tx,
    )
  }

  else(_) {
    fail
  }
}
