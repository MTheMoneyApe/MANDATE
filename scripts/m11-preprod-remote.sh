#!/usr/bin/env bash
# Read and evaluate through Preprod providers. This entry point has no signing or submission.
set +x
set -euo pipefail
umask 077
started_ms=$(date +%s%3N)
# Only fixed checkpoint messages may reach the caller. Discard child stderr.
exec 3>&2 2>/dev/null
checkpoint=CONFIG
stage=''
cleanup() {
  local rc=$?
  if (( rc != 0 )) && [[ $checkpoint != REPORTED ]]; then
    printf 'M11_%s Preflight failed at this checkpoint.\n' "$checkpoint" >&3
  fi
  if [[ -n $stage ]]; then rm -rf -- "$stage"; fi
}
trap cleanup EXIT
if (( $# != 3 )) && ! [[ $# == 4 && $4 == --synthetic ]]; then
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
checkpoint=PATHS
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
target=$(realpath -m -- "$1")
[[ ! -e $target && ! -L $target ]]
config=$(realpath -e -- "$2")
cd -- "$root"
checkpoint=CHECKOUT
tracked=$(git status --porcelain --untracked-files=no)
[[ -z $tracked ]] || { echo 'Use a clean release checkout' >&2; exit 2; }
# Compile before taking an observation. See the runbook for the freshness requirement.
checkpoint=BLUEPRINT
tsx=off-chain/node_modules/.bin/tsx
[[ -x $tsx && -s blueprint/plutus.json ]] || { echo 'Run just build first' >&2; exit 2; }
# Pin the verified ABI v4 release blueprint before deriving deployment hashes.
blueprint_hash=5e413840fd5a7e2fb580b54008b46152192ab6de2386350f717e8bc9c676e67c
printf '%s  blueprint/plutus.json\n' "$blueprint_hash" | sha256sum --status -c - || {
  echo 'Blueprint differs from the verified release. Rebuild with the release toolchain.' >&2
  exit 2
}
# Regenerate the bundle from the exact blueprint hashed into the evidence.
bundle_ms=$(date +%s%3N)
checkpoint=BUNDLE
npm --prefix off-chain run --silent bundle-blueprint >/dev/null
checkpoint=STAGING
stage=$(mktemp -d -- "$(dirname -- "$target")/.mandate-preprod.XXXXXX")
derive_ms=$(date +%s%3N)
checkpoint=DERIVE
if [[ -z ${PREPROD_SETTINGS_SEED:-} && -z ${PREPROD_SETTINGS_POLICY_ID:-} ]]; then
  echo 'Set PREPROD_SETTINGS_SEED (and optional PREPROD_SETTINGS_ADMIN_KEY_HASH) or PREPROD_SETTINGS_POLICY_ID' >&2
  exit 2
fi
if [[ -n ${PREPROD_ESCROW_REF_FUNDING:-} && -z ${PREPROD_ADAPTER_REF_FUNDING:-} ]]; then
  echo 'Rename legacy PREPROD_ESCROW_REF_FUNDING to PREPROD_ADAPTER_REF_FUNDING' >&2
  exit 2
fi
"$tsx" off-chain/scripts/derive-preprod.ts "${PREPROD_VAULT_SEED:?}" "${PREPROD_ORACLE_SEED:?}" \
  "${PREPROD_ORACLE_KEY_HASH:?}" "${PREPROD_OWNER_KEY_HASH:?}" "${PREPROD_PAYOUT_ADDRESS:?}" "$stage" \
  > "$stage/deployment-registry.json"
prepared_ms=$(date +%s%3N)
checkpoint=OBSERVATION
observed=$3
if [[ ${4:-} == --synthetic ]]; then
  echo 'M11_SYNTHETIC_UNSIGNED_ONLY' >&3
  if [[ $observed == --prompt ]]; then
    echo 'Enter the synthetic observation time (YYYY-MM-DDTHH:MM:SSZ)' >&3
    IFS= read -r observed
  fi
fi
mint_ms=$(date +%s%3N)
checkpoint=MINT_DATA
"$tsx" off-chain/scripts/preprod-mint-data.ts "$stage" "$config" "$observed" "${4:-}" > "$stage/mint-plan.json"
export DEMETER_BLOCKFROST_API_KEY
if [[ -v DEMETER_OGMIOS_API_KEY ]]; then export DEMETER_OGMIOS_API_KEY; fi
remote_ms=$(date +%s%3N)
printf 'M11_LOCAL wrapperStartMs=%d bundleMs=%d deriveMs=%d preparedMs=%d inputWaitMs=%d mintDataMs=%d localTotalMs=%d\n' \
  "$started_ms" "$((derive_ms - bundle_ms))" "$((prepared_ms - derive_ms))" \
  "$((prepared_ms - started_ms))" "$((mint_ms - prepared_ms))" "$((remote_ms - mint_ms))" "$((remote_ms - started_ms))" >&3
checkpoint=REMOTE_START
# Run Node directly so the dedicated diagnostic descriptor survives the loader.
(cd off-chain && NODE_USE_ENV_PROXY=1 node --import tsx scripts/remote-preprod.ts "$stage" --diagnostic-fd3) >/dev/null || {
  rc=$?
  if (( rc == 78 )); then checkpoint=REPORTED; fi
  exit 1
}
checkpoint=MANIFEST
unset DEMETER_BLOCKFROST_API_KEY DEMETER_OGMIOS_API_KEY
git rev-parse HEAD > "$stage/commit"
cp blueprint/plutus.json "$stage/plutus.json"
printf '%s  %s\n' "$blueprint_hash" "$stage/plutus.json" | sha256sum --status -c -
(cd -- "$stage" && sha256sum ./*.cbor ./*.json ./*.plutus ./commit > evidence.sha256)
checkpoint=PUBLISH_LOCAL
mv -T --no-clobber -- "$stage" "$target"
[[ ! -d $stage ]] || { echo 'Output destination appeared during preparation' >&2; exit 1; }
echo "Unsigned Preprod evidence written."
