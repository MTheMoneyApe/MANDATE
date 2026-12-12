#!/usr/bin/env bash
# Build exactly one unsigned reference publication body using live node parameters.
set -euo pipefail

if (( $# != 5 )); then
  echo 'Usage: build-preprod-reference.sh <evidence-dir> <vault|oracle|escrow> <funding-ref> <funding-and-change-address> <new-unsigned-body>' >&2
  exit 2
fi
evidence=$1
contract=$2
funding=$3
change=$4
body=$5
: "${CARDANO_NODE_SOCKET_PATH:?Set the socket of a synced Preprod node}"
: "${PREPROD_REFERENCE_CUSTODIAN:?Set the public reference custody address}"
custodian=$PREPROD_REFERENCE_CUSTODIAN

[[ $contract == vault || $contract == oracle || $contract == escrow ]]
[[ $funding =~ ^[0-9a-f]{64}#[0-9]+$ ]]
[[ $custodian == addr_test1* && $change == addr_test1* && $custodian != "$change" ]]
[[ ! -e $body ]]
registry="$evidence/deployment-registry.json"
script="$evidence/$contract.plutus"
expected=$(jq -er --arg name "$contract" '.referenceScripts[$name].hash' "$registry")
actual=$(cardano-cli conway transaction policyid --script-file "$script")
[[ $actual == "$expected" ]]
jq -e --arg fund "$funding" '
  .network == "preprod" and .networkMagic == 1 and
  ([.vault.seed, .oracle.seed] | all("\(.txHash)#\(.outputIndex)" != $fund))
' "$registry" >/dev/null

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
node=(--testnet-magic 1)
cardano-cli conway query protocol-parameters "${node[@]}" > "$scratch/parameters.json"
cardano-cli conway query utxo "${node[@]}" --tx-in "$funding" --out-file "$scratch/funding.json"
jq -e --arg ref "$funding" --arg address "$change" '
  .[$ref] | .address == $address and (.value | keys == ["lovelace"]) and
  .datum == null and .datumhash == null and .inlineDatum == null and .referenceScript == null
' "$scratch/funding.json" >/dev/null

# Use a coin value with the same CBOR width as a normal script-reference deposit.
size_result=$(cardano-cli conway transaction calculate-min-required-utxo \
  --protocol-params-file "$scratch/parameters.json" --tx-out "$custodian+1000000000" \
  --tx-out-reference-script-file "$script")
read -r _ minimum extra <<< "$size_result"
[[ $minimum =~ ^[0-9]+$ && -z $extra ]]
cardano-cli conway transaction build "${node[@]}" --tx-in "$funding" \
  --tx-out "$custodian+$minimum" --tx-out-reference-script-file "$script" \
  --change-address "$change" --witness-override 1 --out-file "$body"
