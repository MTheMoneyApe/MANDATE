use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Script, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use vault/accounting
use vault/model.{FeedDatum}
use vault/oracle

pub type FeedAction {
  Publish
}

fn read(
  output: Output,
  currency: assets.PolicyId,
  updater: VerificationKeyHash,
) -> FeedDatum {
  expect output.address == address.from_script(currency)
  expect output.reference_script == None
  expect oracle.feed_value(output.value, currency)
  expect InlineDatum(raw) = output.datum
  expect feed: FeedDatum = raw
  expect feed.updater == updater && oracle.valid_observation(feed.observation)
  feed
}

fn next_feed(
  tx: Transaction,
  currency: assets.PolicyId,
  updater: VerificationKeyHash,
) -> (Output, FeedDatum) {
  expect list.has(tx.extra_signatories, updater)
  expect Some((start, _)) = accounting.finite_window(tx.validity_range, 120_000)
  expect [out] = list.filter(
    tx.outputs,
    fn(output) { output.address.payment_credential == Script(currency) },
  )
  expect
    list.all(
      tx.outputs,
      fn(output) {
        output.address == out.address || assets.quantity_of(
          output.value,
          currency,
          oracle.feed_name,
        ) == 0
      },
    )
  let feed = read(out, currency, updater)
  expect feed.observation.observed_at_ms == start
  (out, feed)
}

validator oracle_feed(seed: OutputReference, updater: VerificationKeyHash) {
  mint(_action: FeedAction, currency: assets.PolicyId, tx: Transaction) {
    expect Some(input) = transaction.find_input(tx.inputs, seed)
    expect input.output.address.payment_credential == VerificationKey(updater)
    let (_, feed) = next_feed(tx, currency, updater)
    tx.mint == assets.from_asset(currency, oracle.feed_name, 1) && feed.observation.sequence == 0
  }

  spend(
    datum: Option<FeedDatum>,
    _action: FeedAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(input) = transaction.find_input(tx.inputs, own_ref)
    expect Script(currency) = input.output.address.payment_credential
    let old = read(input.output, currency, updater)
    let (out, next) = next_feed(tx, currency, updater)
    and {
      datum == Some(old),
      tx.mint == assets.zero,
      assets.lovelace_of(out.value) >= assets.lovelace_of(input.output.value),
      next.observation.sequence == old.observation.sequence + 1,
      next.observation.observed_at_ms > old.observation.observed_at_ms,
      next.observation.offer == old.observation.offer,
      next.observation.ask == old.observation.ask,
      next.observation.offer_decimals == old.observation.offer_decimals,
      next.observation.ask_decimals == old.observation.ask_decimals,
    }
  }

  else(_) {
    fail
  }
}
