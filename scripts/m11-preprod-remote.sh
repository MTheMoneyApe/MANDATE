#!/usr/bin/env bash
# Read and evaluate through Preprod providers. This entry point has no signing or submission.
set +x
set -euo pipefail
umask 077
if (( $# != 3 )); then
  echo 'Usage: m11-preprod-remote.sh <new-evidence-dir> <reviewed-config.json> <oracle-observed-at-utc>' >&2
  exit 2
fi
: "${DEMETER_BLOCKFROST_API_KEY:?Provide the Demeter Blockfrost key locally}"
if [[ -n ${PREPROD_OGMIOS_URL:-} || -n ${PREPROD_OGMIOS_BEARER_TOKEN:-} ]]; then
  echo 'Unset legacy Ogmios settings and use DEMETER_OGMIOS_API_KEY' >&2
  exit 2
fi
# Only the remote process needs these variables.
export -n DEMETER_BLOCKFROST_API_KEY DEMETER_OGMIOS_API_KEY
unset NODE_DEBUG NODE_DEBUG_NATIVE
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
target=$(realpath -m -- "$1")
[[ ! -e $target && ! -L $target ]]
config=$(realpath -e -- "$2")
cd -- "$root"
[[ -z $(git status --porcelain --untracked-files=no) ]] || { echo 'Use a clean release checkout' >&2; exit 2; }
# Compile before taking an observation. See the runbook for the freshness requirement.
tsx=off-chain/node_modules/.bin/tsx
[[ -x $tsx && -s blueprint/plutus.json ]] || { echo 'Run just build first' >&2; exit 2; }
# Pin the verified hackathon release blueprint before deriving deployment hashes.
blueprint_hash=a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef
printf '%s  blueprint/plutus.json\n' "$blueprint_hash" | sha256sum --status -c - || {
  echo 'Blueprint differs from the verified release. Rebuild with the release toolchain.' >&2
  exit 2
}
# Regenerate the bundle from the exact blueprint hashed into the evidence.
npm --prefix off-chain run --silent bundle-blueprint
stage=$(mktemp -d -- "$(dirname -- "$target")/.mandate-preprod.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
"$tsx" off-chain/scripts/derive-preprod.ts "${PREPROD_VAULT_SEED:?}" "${PREPROD_ORACLE_SEED:?}" \
  "${PREPROD_ORACLE_KEY_HASH:?}" "${PREPROD_OWNER_KEY_HASH:?}" "${PREPROD_PAYOUT_ADDRESS:?}" "$stage" \
  > "$stage/deployment-registry.json"
"$tsx" off-chain/scripts/preprod-mint-data.ts "$stage" "$config" "$3" > "$stage/mint-plan.json"
export DEMETER_BLOCKFROST_API_KEY
if [[ -v DEMETER_OGMIOS_API_KEY ]]; then export DEMETER_OGMIOS_API_KEY; fi
NODE_USE_ENV_PROXY=1 "$tsx" off-chain/scripts/remote-preprod.ts "$stage"
unset DEMETER_BLOCKFROST_API_KEY DEMETER_OGMIOS_API_KEY
git rev-parse HEAD > "$stage/commit"
cp blueprint/plutus.json "$stage/plutus.json"
printf '%s  %s\n' "$blueprint_hash" "$stage/plutus.json" | sha256sum --status -c -
(cd -- "$stage" && sha256sum ./*.cbor ./*.json ./*.plutus ./commit > evidence.sha256)
mv -T --no-clobber -- "$stage" "$target"
[[ ! -d $stage ]] || { echo 'Output destination appeared during preparation' >&2; exit 1; }
echo "Unsigned Preprod evidence written to $target"
