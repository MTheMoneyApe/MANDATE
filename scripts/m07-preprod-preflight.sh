#!/usr/bin/env bash
# Rate, seeds and funding must be reviewed public inputs. This tool only queries and builds.
set -euo pipefail

if (( $# != 3 )); then
  echo 'Usage: m07-preprod-preflight.sh <new-evidence-dir> <reviewed-config.json> <oracle-observed-at-utc>' >&2
  exit 2
fi
: "${CARDANO_NODE_SOCKET_PATH:?Set a synced Preprod node socket}"
: "${PREPROD_ESCROW_REF_FUNDING:?Set the Escrow reference funding out-ref}"
: "${PREPROD_VAULT_COLLATERAL:?Set the owner mint collateral out-ref}"
: "${PREPROD_ORACLE_COLLATERAL:?Set the publisher mint collateral out-ref}"
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
inputs=(
  "${PREPROD_VAULT_SEED:?}" "${PREPROD_ORACLE_SEED:?}"
  "${PREPROD_VAULT_REF_FUNDING:?}" "${PREPROD_ORACLE_REF_FUNDING:?}" "$PREPROD_ESCROW_REF_FUNDING"
  "$PREPROD_VAULT_COLLATERAL" "$PREPROD_ORACLE_COLLATERAL"
)
for ref in "${inputs[@]}"; do
  [[ $ref =~ ^[0-9a-f]{64}#(0|[1-9][0-9]{0,4})$ ]] || { echo 'Invalid out-ref' >&2; exit 2; }
done
[[ $(printf '%s\n' "${inputs[@]}" | sort -u | wc -l) -eq ${#inputs[@]} ]] || {
  echo 'Each seed, collateral and reference publication requires a distinct out-ref' >&2
  exit 2
}
config=$(realpath -e -- "$2")
observed=$3
"$root/scripts/preprod-deployment-gate.sh" "$1"
out=$(cd -- "$1" && pwd)
node=(--testnet-magic 1)
registry="$out/deployment-registry.json"
"$root/scripts/build-preprod-reference.sh" "$out" escrow "$PREPROD_ESCROW_REF_FUNDING" \
  "$PREPROD_REF_CHANGE_ADDRESS" "$out/escrow-reference.unsigned"

query_args=()
for ref in "${inputs[@]}"; do query_args+=(--tx-in "$ref"); done
cardano-cli conway query utxo "${node[@]}" "${query_args[@]}" --out-file "$out/m07-utxos.json"
jq -e --argjson count "${#inputs[@]}" 'length == $count' "$out/m07-utxos.json" >/dev/null
low=$(cardano-cli query slot-number "${node[@]}" "$observed")
current=$(cardano-cli query slot-number "${node[@]}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
[[ $low =~ ^[0-9]+$ && $current =~ ^[0-9]+$ ]]
high=$((low+60))
if (( low > current || high <= current )); then
  echo 'Oracle observation must start the current 60-slot validity window' >&2
  exit 2
fi
"$root/off-chain/node_modules/.bin/tsx" "$root/off-chain/scripts/preprod-mint-data.ts" \
  "$out" "$config" "$observed" > "$out/mint-plan.json"

params="$out/protocol-parameters.json"
max_size=$(jq -er '.maxTxSize | numbers | select(. > 0)' "$params")
collateral_pct=$(jq -er '.collateralPercentage | numbers | select(. > 0)' "$params")
pure_ada() {
  jq -er --arg ref "$1" --arg address "$2" '
    .[$ref] | select(.address == $address and (.value|keys == ["lovelace"]) and
      .datum == null and .datumhash == null and .inlineDatum == null and .referenceScript == null)
    | .value.lovelace | numbers | select(. > 0)
  ' "$out/m07-utxos.json"
}

for contract in oracle vault; do
  if [[ $contract == oracle ]]; then
    seed=$PREPROD_ORACLE_SEED
    collateral=$PREPROD_ORACLE_COLLATERAL
    payer=$PREPROD_PUBLISHER_ADDRESS
    signer=$PREPROD_ORACLE_KEY_HASH
  else
    seed=$PREPROD_VAULT_SEED
    collateral=$PREPROD_VAULT_COLLATERAL
    payer=$PREPROD_OWNER_ADDRESS
    signer=$PREPROD_OWNER_KEY_HASH
  fi
  seed_ada=$(pure_ada "$seed" "$payer")
  collateral_ada=$(pure_ada "$collateral" "$payer")
  script="$out/$contract.plutus"
  expected=$(jq -er --arg name "$contract" '.referenceScripts[$name].hash' "$registry")
  [[ $(cardano-cli conway transaction policyid --script-file "$script") == "$expected" ]]
  address=$(jq -er --arg name "$contract" '.[$name].address' "$registry")
  capital=$(jq -er --arg name "$contract" '.[$name].lovelace' "$out/mint-plan.json")
  asset=$(jq -er --arg name "$contract" '.[$name].asset' "$out/mint-plan.json")
  output="$address+$capital+1 $asset"
  datum=(--tx-out-inline-datum-cbor-file "$out/$contract-datum.cbor")
  minimum_line=$(cardano-cli conway transaction calculate-min-required-utxo \
    --protocol-params-file "$params" --tx-out "$output" "${datum[@]}")
  read -r _ minimum extra <<< "$minimum_line"
  [[ $minimum =~ ^[0-9]+$ && -z $extra ]]
  (( capital >= minimum && seed_ada > capital ))
  body="$out/$contract-mint.unsigned"
  cardano-cli conway transaction build "${node[@]}" --tx-in "$seed" --tx-in-collateral "$collateral" \
    --tx-out "$output" "${datum[@]}" --change-address "$payer" --required-signer-hash "$signer" \
    --invalid-before "$low" --invalid-hereafter "$high" --mint "1 $asset" \
    --mint-script-file "$script" --mint-redeemer-file "$out/mint-redeemer.json" \
    --witness-override 1 --out-file "$body"
  cardano-cli debug transaction view --tx-body-file "$body" > "$body.view.json"
  fee=$(jq -er '.fee | capture("^(?<fee>[0-9]+) Lovelace$").fee' "$body.view.json")
  unsigned_bytes=$(jq -er '.cborHex | length / 2' "$body")
  # Conservative allowance for one vkey witness and its CBOR framing.
  (( collateral_ada >= (fee * collateral_pct + 99) / 100 && unsigned_bytes + 128 <= max_size ))
  jq -e --arg seed "$seed" --arg addr "$address" '
    .inputs == [$seed] and .outputs[0].address == $addr and (.redeemers|length) == 1
  ' "$body.view.json" >/dev/null
  jq -e --slurpfile params "$params" '
    .redeemers[0].redeemer["execution units"] as $used |
    $params[0].maxTxExecutionUnits as $limit |
    ($used.memory | numbers) > 0 and ($used.steps | numbers) > 0 and
    $used.memory <= ($limit.memory | numbers) and $used.steps <= ($limit.steps | numbers)
  ' "$body.view.json" >/dev/null
  cardano-cli conway transaction calculate-plutus-script-cost online "${node[@]}" \
    --tx-file "$body" --out-file "$body.plutus-cost.json"
  jq -e 'type == "array" and length == 1' "$body.plutus-cost.json" >/dev/null
  jq -n --argjson bytes "$unsigned_bytes" --arg fee "$fee" --arg minimum "$minimum" \
    --arg collateral "$collateral_ada" --slurpfile body "$body.view.json" \
    '{unsignedBytes: $bytes, estimatedSignedUpperBytes: ($bytes + 128), feeLovelace: $fee,
      minAdaLovelace: $minimum, collateralLovelace: $collateral, redeemers: $body[0].redeemers}' \
    > "$body.metrics.json"
done

for body in "$out"/*.unsigned; do
  size=$(jq -er '.cborHex | length / 2' "$body")
  (( size + 128 <= max_size ))
  cardano-cli conway transaction txid --tx-body-file "$body" > "$body.txid"
done
cardano-cli debug transaction view --tx-body-file "$out/escrow-reference.unsigned" > "$out/escrow-reference.unsigned.view.json"
escrow_size=$(jq -er '.cborHex | length / 2' "$out/escrow-reference.unsigned")
(( escrow_size + 128 <= max_size ))
jq -e --arg fund "$PREPROD_ESCROW_REF_FUNDING" --arg custody "$PREPROD_REFERENCE_CUSTODIAN" '
  .inputs == [$fund] and (.redeemers | length == 0) and .mint == null and
  any(.outputs[]; .address == $custody and .["reference script"] != null)
' "$out/escrow-reference.unsigned.view.json" >/dev/null
jq -n --argjson bytes "$escrow_size" --slurpfile view "$out/escrow-reference.unsigned.view.json" '
  {unsignedBytes: $bytes, estimatedSignedUpperBytes: ($bytes + 128), fee: $view[0].fee,
    exUnits: {memory: 0, steps: 0}, outputs: [$view[0].outputs[] | {address, amount}]}
' > "$out/escrow-reference.unsigned.metrics.json"

(
  cd -- "$out"
  jq --arg escrowRef "$(jq -er .txhash escrow-reference.unsigned.txid)" \
    --arg vaultRef "$(jq -er .txhash vault-reference.unsigned.txid)" \
    --arg oracleRef "$(jq -er .txhash oracle-reference.unsigned.txid)" \
    --arg oracleMint "$(jq -er .txhash oracle-mint.unsigned.txid)" \
    --arg vaultMint "$(jq -er .txhash vault-mint.unsigned.txid)" '
      . + {status:"unsigned-unconfirmed", candidates: {
        vaultReferenceTx: $vaultRef, oracleReferenceTx: $oracleRef, escrowReferenceTx: $escrowRef,
        oracleMintTx: $oracleMint, vaultMintTx: $vaultMint
      }}
    ' deployment-registry.json > candidate-registry.json
  sha256sum ./*.unsigned ./*.plutus ./*-datum.cbor ./*.txid ./*.metrics.json \
    ./*.view.json ./*.plutus-cost.json ./mint-redeemer.json ./deployment-registry.json \
    ./candidate-registry.json ./mint-plan.json ./m07-utxos.json \
    ./protocol-parameters.json ./tip.json > evidence.sha256
)
echo "Unsigned Preprod plan saved in $out"
