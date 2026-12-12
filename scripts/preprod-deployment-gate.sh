#!/usr/bin/env bash
# Collect live Preprod evidence and build two unsigned reference publications.
set -euo pipefail

if (( $# != 1 )); then
  echo 'Usage: preprod-deployment-gate.sh <new-evidence-dir>' >&2
  exit 2
fi
: "${CARDANO_NODE_SOCKET_PATH:?Set a synced Preprod node socket}"
: "${PREPROD_VAULT_SEED:?Set the reserved Vault seed txHash#index}"
: "${PREPROD_ORACLE_SEED:?Set the reserved Oracle seed txHash#index}"
: "${PREPROD_OWNER_KEY_HASH:?Set the public owner payment key hash}"
: "${PREPROD_ORACLE_KEY_HASH:?Set the public publisher payment key hash}"
: "${PREPROD_PAYOUT_ADDRESS:?Set the immutable payout address}"
: "${PREPROD_OWNER_ADDRESS:?Set the owner seed address}"
: "${PREPROD_PUBLISHER_ADDRESS:?Set the publisher seed address}"
: "${PREPROD_REFERENCE_CUSTODIAN:?Set the reference custody address}"
: "${PREPROD_VAULT_REF_FUNDING:?Set the Vault reference funding out-ref}"
: "${PREPROD_ORACLE_REF_FUNDING:?Set the Oracle reference funding out-ref}"
: "${PREPROD_REF_CHANGE_ADDRESS:?Set the reference funding/change address}"
[[ $PREPROD_VAULT_REF_FUNDING != "$PREPROD_ORACLE_REF_FUNDING" ]] || {
  echo 'Reference publications require separate funding UTxOs' >&2
  exit 2
}

scripts_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
"$scripts_dir/prepare-preprod.sh" "$1" "$PREPROD_VAULT_SEED" "$PREPROD_ORACLE_SEED" \
  "$PREPROD_ORACLE_KEY_HASH" "$PREPROD_OWNER_KEY_HASH" "$PREPROD_PAYOUT_ADDRESS"
evidence=$(cd -- "$1" && pwd)
jq -e '(.slot | numbers) and (.block | numbers) and
  ((.syncProgress | tonumber) == 100)' "$evidence/tip.json" >/dev/null
jq -e --arg vault "$PREPROD_VAULT_SEED" --arg oracle "$PREPROD_ORACLE_SEED" \
  --arg owner "$PREPROD_OWNER_ADDRESS" --arg publisher "$PREPROD_PUBLISHER_ADDRESS" \
  '.[$vault].address == $owner and .[$oracle].address == $publisher' \
  "$evidence/seed-utxos.json" >/dev/null

for item in owner publisher; do
  if [[ $item == owner ]]; then
    address=$PREPROD_OWNER_ADDRESS
    expected=$PREPROD_OWNER_KEY_HASH
  else
    address=$PREPROD_PUBLISHER_ADDRESS
    expected=$PREPROD_ORACLE_KEY_HASH
  fi
  # The first address-header nibble 0, 2, 4 or 6 denotes a payment key.
  # Bytes 1..28 carry that key hash in a Shelley payment address.
  cardano-cli address info --address "$address" |
    jq -e --arg key "$expected" '.base16 | test("^[0246]0" + $key)' >/dev/null
  cardano-cli conway query utxo --testnet-magic 1 --address "$address" \
    --out-file "$evidence/$item-utxos.json"
done

max_size=$(jq -er '.maxTxSize | numbers | select(. > 0)' "$evidence/protocol-parameters.json")
for contract in vault oracle; do
  if [[ $contract == vault ]]; then
    funding=$PREPROD_VAULT_REF_FUNDING
  else
    funding=$PREPROD_ORACLE_REF_FUNDING
  fi
  body="$evidence/$contract-reference.unsigned"
  "$scripts_dir/build-preprod-reference.sh" "$evidence" "$contract" "$funding" \
    "$PREPROD_REF_CHANGE_ADDRESS" "$body"
  cardano-cli conway transaction txid --tx-body-file "$body" > "$body.txid"
  cardano-cli debug transaction view --tx-body-file "$body" > "$body.view.json"
  jq -e --arg fund "$funding" --arg custody "$PREPROD_REFERENCE_CUSTODIAN" '
    .inputs == [$fund] and (.redeemers | length == 0) and .mint == null and
    any(.outputs[]; .address == $custody and .["reference script"] != null)
  ' "$body.view.json" >/dev/null
  unsigned_bytes=$(jq -er '.cborHex | length / 2' "$body")
  (( unsigned_bytes < max_size ))
  jq -n --argjson bytes "$unsigned_bytes" --argjson max "$max_size" \
    --slurpfile body "$body.view.json" \
    '{unsignedBytes: $bytes, maxTxSize: $max, fee: $body[0].fee,
      exUnits: {memory: 0, steps: 0}, outputs: [$body[0].outputs[] | {address, amount}]}' \
    > "$body.metrics.json"
done

echo "Unsigned reference evidence saved in $evidence"
