#!/usr/bin/env bash
# Builds an offline release manifest and optionally collects read-only node evidence.
set -euo pipefail

if (( $# != 6 )); then
  echo 'Usage: prepare-preprod.sh <new-evidence-dir> <vault-ref> <oracle-ref> <updater-key-hash> <owner-key-hash> <payout>' >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
mkdir -- "$1"
evidence=$(cd -- "$1" && pwd)
cd "$root"
shift

if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  echo 'Tracked files must match the release commit' >&2
  exit 1
fi

just build
git rev-parse HEAD > "$evidence/commit"
cp blueprint/plutus.json "$evidence/plutus.json"
(cd "$evidence" && sha256sum plutus.json > blueprint.sha256)
jq '[.validators[] | {title, hash}]' "$evidence/plutus.json" > "$evidence/templates.json"
{ aiken --version; just --version; node --version; npm --version; } > "$evidence/tool-versions.txt"
off-chain/node_modules/.bin/tsx off-chain/scripts/derive-preprod.ts "$@" "$evidence" > "$evidence/deployment-registry.json"

if [[ -n ${CARDANO_NODE_SOCKET_PATH:-} ]]; then
  cardano-cli conway query tip --testnet-magic 1 > "$evidence/tip.json"
  cardano-cli conway query protocol-parameters --testnet-magic 1 > "$evidence/protocol-parameters.json"
  cardano-cli conway query utxo --testnet-magic 1 --tx-in "$1" --tx-in "$2" \
    --out-file "$evidence/seed-utxos.json"
  jq -e --arg vault "$1" --arg oracle "$2" 'has($vault) and has($oracle)' \
    "$evidence/seed-utxos.json" >/dev/null
fi

if [[ -n ${BLOCKFROST_PREPROD_PROJECT_ID:-} ]]; then
  NODE_USE_ENV_PROXY=1 off-chain/node_modules/.bin/tsx off-chain/scripts/preprod-evidence.ts     "$evidence/deployment-registry.json" > "$evidence/blockfrost-preprod.json.pending"
  mv -- "$evidence/blockfrost-preprod.json.pending" "$evidence/blockfrost-preprod.json"
fi
