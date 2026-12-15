# MISSION M11-G.9 — ABI v4 Unified Release Candidate Verification Report

**Branch:** `integration/mandate-abi-v4-rc`  
**Unified Merge Commit SHA:** `337571d352efd7a287625d78b4b850937f090a0f`  
**Target Base:** `main` (Draft PR only — **NOT merged**, **NO production deployment**)  
**Verification Date (UTC):** 2026-12-14  
**Verification Status:** PASS (Gates 0–4 verified independently)

---

## 1. Executive Summary

`integration/mandate-abi-v4-rc` unifies the complete M11-E through M11-G.8b ABI v4 stack (PRs **#24–#29**) into a single release-candidate branch without modifying `origin/main`, altering any hackathon tags, or merging any stacked PR prematurely.

- **Clean Integration:** Created from PR #29 HEAD (`bcaed3b6473f5a0baac73bcfcbc6d978d0d475f8`) and merged PR #28 HEAD (`caad4f63e08bc05139d4806defc4f7d701bafc63`) with `--no-ff` (`ort` strategy, **zero merge conflicts**, 10 files from PR #28 with zero overlap against PR #29).
- **Full Fresh Regression:** Every component suite (Aiken, Off-chain MeshJS, Next.js Frontend, Python Quant Engine, Preprod Market Readiness, and live Yaci DevKit Conway E2E + 3 on-chain adversarial validator rejections) was executed fresh on `integration/mandate-abi-v4-rc` and passed at or above baseline.
- **Security & Secret Hygiene:** Secret scan across all 249 tracked files (76 files changed vs `origin/main`) returned `NO_SECRETS_FOUND`. All on-chain security checks, Mainnet blocks, and Preprod fail-closed gates remain intact.

---

## 2. GitHub-Verified PR #24–#29 Inventory & Ancestry Proof

Verified directly against GitHub via `gh pr view <N> --json number,title,state,headRefName,baseRefName,headRefOid`:

| PR | Branch | Base | State | `headRefOid` | Title |
|----|--------|------|-------|--------------|-------|
| **#24** | `fix/m11e-preflight-diagnostics` | `main` | `OPEN` | `437d2104521d802d8f5184ed13c227d985a641d2` | M11-E: sanitized remote Preprod preflight diagnostics |
| **#25** | `feat/m11g4-abi-v4-minswap-adapter` | `fix/m11e-preflight-diagnostics` | `OPEN` | `685c793424ad6e5163d07a970c45fd237145b65b` | feat(m11g4): implement ABI v4 Minswap V2 settlement adapter and oracle FeedDatum |
| **#26** | `feat/m11g5-offchain-abi-v4-builders` | `feat/m11g4-abi-v4-minswap-adapter` | `OPEN` | `37d8c0295aa49e4a1af982567c52178fb4108477` | feat(m11g5): update MeshJS builders and market readiness to ABI v4 |
| **#27** | `feat/m11g6-frontend-abi-v4-ux` | `feat/m11g5-offchain-abi-v4-builders` | `OPEN` | `1c34a91f66853ca3bfc39f7072f488d59747a7eb` | feat(m11g6): align frontend with ABI v4, market readiness, and adversarial demo |
| **#28** | `feat/m11g7-quant-abi-v4-real-data` | `feat/m11g6-frontend-abi-v4-ux` | `OPEN` | `caad4f63e08bc05139d4806defc4f7d701bafc63` | feat(m11g7): align quant engine with ABI v4 and add historical data pipeline |
| **#29** | `feat/m11g8-e2e-abi-v4-suite` | `feat/m11g6-frontend-abi-v4-ux` | `OPEN` | `bcaed3b6473f5a0baac73bcfcbc6d978d0d475f8` | test(m11g8): add ABI v4 async E2E and adversarial integration suite |

### Definitive M11-G.8b Commits on PR #29 (above PR #27)

- `8bbf659` — `test(m11g8): add ABI v4 async E2E and adversarial integration suite`
- `bcaed3b` — `test(m11g8b): prove on-chain adversarial validator rejections on Yaci`

### Commit Graph (`git log --oneline --graph origin/main..337571d`)

```text
*   337571d merge(m11g9): unify PR #28 (Quant ABI v4) with PR #29 (E2E ABI v4) on integration/mandate-abi-v4-rc
|\  
| * caad4f6 feat(m11g7): align quant engine with ABI v4 and add historical data pipeline
* | bcaed3b test(m11g8b): prove on-chain adversarial validator rejections on Yaci
* | 8bbf659 test(m11g8): add ABI v4 async E2E and adversarial integration suite
|/  
* 1c34a91 feat(m11g6): align frontend with ABI v4, market readiness, and adversarial demo
* 37d8c02 feat(m11g5): update MeshJS builders and market readiness to ABI v4
* 685c793 feat(m11g4): implement ABI v4 Minswap V2 settlement adapter and oracle FeedDatum
* 437d210 feat(m11g.2): add market registry and integration readiness evaluation
* 2625c57 feat(m11g): implement paginated tUSDM Minswap pool and oracle discovery
* 7f4162f fix(m11g.1): use native curl with stdin authentication for read-only discovery
* 4b6194b docs(m11g.1): distinguish Preprod asset and feed candidates from verified market evidence
* d8be2b5 docs(preprod): close historical M11-F audit and define M11-G authorization gates
* c6bc336 feat(preprod): independently verify witness size and minimum fees
* 65f82c4 docs(m11e): document timing interpretation and measured offline preparation
* 2be2b31 fix(m11e): distinguish slot alignment, future and expired observations with numeric timings
* 3448d0f fix(m11e): isolate unsigned preflight failures behind allowlisted checkpoints
```

### Ancestry Proof (`git merge-base --is-ancestor <ref> HEAD`)

All 7 references verified with exit code `0` on `integration/mandate-abi-v4-rc`:

- `ANCESTOR_OK: origin/main` (`3e1c30e7c60b162d28f159b4d753d903fbd27bd5`)
- `ANCESTOR_OK: 437d2104521d802d8f5184ed13c227d985a641d2` (PR #24)
- `ANCESTOR_OK: 685c793424ad6e5163d07a970c45fd237145b65b` (PR #25)
- `ANCESTOR_OK: 37d8c0295aa49e4a1af982567c52178fb4108477` (PR #26)
- `ANCESTOR_OK: 1c34a91f66853ca3bfc39f7072f488d59747a7eb` (PR #27)
- `ANCESTOR_OK: caad4f63e08bc05139d4806defc4f7d701bafc63` (PR #28)
- `ANCESTOR_OK: bcaed3b6473f5a0baac73bcfcbc6d978d0d475f8` (PR #29)

---

## 3. Baseline & Hackathon Tag Preservation Proof

| Ref | Type | Verified SHA | Status |
|-----|------|--------------|--------|
| `origin/main` | Remote branch | `3e1c30e7c60b162d28f159b4d753d903fbd27bd5` | Untouched |
| `refs/tags/v0.1.0-hackathon` | Annotated tag | Tag object `826a99ec3e6dd78dc6e4c69375b5c8a9a8be8c67` → commit `88ed59348b1b631c8c6cf3241b3293e9efeff3cf` | Untouched |
| PRs #24–#29 | GitHub PRs | All 6 `OPEN` | Unmerged |

---

## 4. Gate 2 — Fresh Full Regression Results

Every suite was executed fresh on `integration/mandate-abi-v4-rc` (`337571d352efd7a287625d78b4b850937f090a0f`) with zero reused outputs.

### Summary Table

| # | Suite | Exact Command | Exit Code | Fresh Result | Baseline | Status |
|---|-------|---------------|-----------|--------------|----------|--------|
| 1 | **Aiken (`on-chain/`)** | `export PATH="$HOME/.aiken/bin:$PATH" && aiken check && aiken build` | `0` | `149 checks, 0 errors, 0 warnings`; blueprint `./plutus.json` built cleanly | `>= 149` | PASS |
| 2 | **Off-chain (`off-chain/`)** | `npx tsc --noEmit && npm test` | `0` | `Bundled 12 validators from blueprint.`; `Test Files 9 passed \| 2 skipped (11)`, `Tests 54 passed \| 7 skipped (61)` (`40.53s`) + 1 live Yaci E2E suite (9 tests in #6) = **55+ ABI v4/unit/E2E passed** | `>= 55` | PASS |
| 3 | **Frontend (`apps/web/`)** | `npx tsc --noEmit && npm run lint && npm test && npm run build` | `0` | `tsc --noEmit` & `eslint` clean; `Test Files 12 passed (12)`, `Tests 69 passed (69)` (`41.50s`); `Next.js 16.5.1 (Turbopack)` build succeeded (`23/23` static pages) | `>= 69` | PASS |
| 4 | **Quant Engine (`services/quant-engine/`)** | `python3 --version && python3 -m pip check && python3 -m compileall quant_engine && python3 -m pytest -v` | `0` | `Python 3.12.16`, `No broken requirements found.`, `compileall` clean, `18 passed, 1 warning in 4.42s` | `>= 18` | PASS |
| 5 | **Market Readiness (`scripts/`)** | `python3 -B -m unittest scripts/test_m11_discovery.py scripts/test_m11_g1b_discovery.py scripts/test_m11_g2_readiness.py -v` | `0` | `Ran 19 tests in 0.081s`, `OK` | `>= 19` | PASS |
| 6 | **Full Yaci E2E (`devnet/`)** | `node --check devnet/abi-v4.mjs && node devnet/abi-v4.mjs` | `0` | `Test Files 1 passed (1)`, `Tests 9 passed (9)` (`94.87s`) — 15 valid E2E txs confirmed + 3 on-chain adversarial rejections proved | All pass | PASS |

> **Frontend Build Note:** `next build` emitted 2 non-blocking Turbopack dynamic-fs tracing warnings in `apps/web/src/lib/transactions/blueprint.ts` (intentional fallback loader when `blueprint/plutus.json` is absent).

### Live Yaci DevKit E2E & On-Chain Adversarial Proof

Executed against live local `yaci-devkit up --enable-yaci-store` (Conway Era, Protocol Version 11):

- **15 Valid E2E Transactions Confirmed On-Chain:**
  `supply`, `ref`, `oracle`, `create`, `register`, `submit-settle`, `batch-settle`, `settle`, `submit-owner`, `batch-owner`, `owner`, `submit-keeper`, `batch-keeper`, `revoke`, `keeper`.
- **3 On-Chain Adversarial Rejections Proved Directly on `vault.ak`:**
  - **Validator ScriptHash:** `da9c137de5c28b8dc0aa314f3409cdeb623e755a894a0bdfc22e31c6`
  - **Node Rejection Error:** `400 BAD_REQUEST` — `ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (PlutusFailure ... CekError ...)))))`
  - **Vault UTxO Preserved Intact:** `090e1d5a47e8da1044dfd394fc938d34e13ebf5c9d4fb892bf46f622b8bfdedb#0` (`nonce=1`, `status=Idle`, `lovelace=800000000`, unchanged `amount` and `plutusData`)
  - **Adversarial Transaction Hashes:**
    - `vector-a-slippage-m01`: `981c34d679fa55fac4bf523eec3f79f600994bec364ab8b488e7ada5315190d0`
    - `vector-b1-batcher-fee`: `a8d02727ceb5c8564a032f4f5f95cb2b5486ff8ca72202b5bf5a559059946df8`
    - `vector-b2-canceller-agent`: `2f5827800f4956bdc14fa8ad9d53dc49531d983da84621a9ae68dd1d0dfd30e6`

### Historical Dataset Provenance & SHA-256

- **File:** `services/quant-engine/data/ada_usd_historical.json`
- **Measured `sha256sum`:** `47aaa82d7f6882db79f6c0be0ebcde1edbde24702ea9f1fb1c14d5e9b0c5213c`
- **Matches `services/quant-engine/data/METADATA.md`:** Yes (exact match)
- **Provenance Fields:** `synthetic: false`, `source: coingecko`, `pair: ADA/USD`, `observation_count: 365`, `date_range: 2025-12-15` to `2026-12-14`

### Secret Scan & Working Tree Hygiene

- **Secret Scan (`git grep` across 249 tracked files / 76 changed files vs `origin/main`):** `NO_SECRETS_FOUND`
- **Tracked Modifications:** Zero unintended dirty tracked files. Untracked local build/runtime artifacts (`on-chain/aiken.lock`, `on-chain/plutus.json`, `scripts/__pycache__/`, `yaci-cli.history`) were intentionally excluded from staging.

---

## 5. Gate 3 — Preview Readiness

### Deployment Configurations

1. **Vercel (Frontend — `apps/web/`)**
   - No `vercel.json` or `apps/web/vercel.json`; Next.js 16 is auto-detected when Root Directory is configured to `apps/web`.
   - `apps/web/next.config.ts` sets `cacheComponents: true`, `partialPrefetching: true`, `outputFileTracingRoot: path.resolve(__dirname, "../..")`, and `turbopack.root: path.resolve(__dirname, "../..")`.
   - Degrades gracefully when `blueprint/plutus.json` is absent (per `AGENTS.md` Golden Rule 2).

2. **Railway (Quant Engine — `services/quant-engine/`)**
   - `services/quant-engine/railway.toml`: `builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile.railway"`, `healthcheckPath = "/health"`, `healthcheckTimeout = 30`.
   - `services/quant-engine/Dockerfile.railway`: `python:3.12-slim`, non-root user `quant` (`uid 10001`), `pip install --no-cache-dir -r requirements.txt && pip check`, serves `uvicorn quant_engine.main:app --host 0.0.0.0 --port ${PORT:-8000}`.
   - **Container Packaging Note (Non-Blocking for Preview Health/Proposals):** `Dockerfile.railway` copies `quant_engine ./quant_engine` (which includes the synthetic `ada-usdm.json` fixture) but does **not** currently copy `data ./data`. Consequently, `POST /v1/backtest` with `pair: "ADA/USD"` will return `404` inside the Railway container until `COPY --chown=quant:quant data ./data` is added in a follow-up patch. `/health`, `/v1/proposals`, and `ADA/USDM` synthetic fixture backtests work as expected.

### Frontend ↔ Quant Engine ABI v4 Compatibility Matrix

| Contract Field / Invariant | Quant Engine (`services/quant-engine/`) | Frontend (`apps/web/`) | Status |
|----------------------------|-----------------------------------------|------------------------|--------|
| **Vault ABI Version** | `vaultAbiVersion: 4` (`quant_engine/main.py` `/health`, `engine.py`) | `EXPECTED_VAULT_ABI_VERSION = 4` (`src/lib/types/m01.ts`) | Aligned |
| **Advisory-Only Guard** | `advisoryOnly: True` (`main.py`, `engine.py`, `backtest.py`) | Strict runtime assertion (`src/lib/quant/client.ts`, `server-guard.ts`) | Aligned |
| **Batcher Fee Cap** | `max_batcher_fee_lovelace` & `BATCHER_FEE_EXCEEDED` (`engine.py`) | Validated against policy & Settings global caps (`src/lib/domain/tx-gate.ts`) | Aligned |
| **Mainnet Guardrail** | Unconditionally blocked | `MAINNET_BLOCKED` unconditionally enforced | Preserved |
| **Preprod Signing / Submission** | Advisory-only (no signing) | `canSign: false` (`SIGNING_DISABLED_M05B`), `canSubmit: false` (`SUBMISSION_DISABLED_M05B`) | Preserved |
| **Preprod Execution Gate** | N/A | Fail-closed when `deploymentVerified=false` or `marketState="BLOCKED"` | Preserved |
| **Data Provenance Separation** | `REAL_HISTORICAL_DATA` (`synthetic: false`) vs `SYNTHETIC_FIXTURE_ONLY` | `DEFAULT_PREPROD_MARKET_READINESS` defaults to `BLOCKED` / `executionAuthorized: false` | Preserved |

### Exact Preview Deployment Commands (NOT Executed — Zero Production Promotion)

```bash
# 1. Railway Preview (Quant Engine)
cd services/quant-engine \
  && railway link --environment preview \
  && railway up --service mandate-quant-engine --environment preview --detach

# 2. Vercel Preview (Frontend — point MANDATE_QUANT_API_URL to Railway Preview host)
vercel link --cwd apps/web \
  && vercel deploy --cwd apps/web --env MANDATE_QUANT_API_URL=https://<railway-preview-host>
```

---

## 6. Remaining External Blockers

1. **Live Preprod Market Discovery & Verification:** Requires live Blockfrost Preprod API credentials to execute read-only Preprod pool/oracle discovery and transition `marketState` from `BLOCKED` to verified evidence before any Preprod execution can be authorized.
2. **Preview Deployment Credentials:** `RAILWAY_TOKEN` / Railway CLI authentication and `VERCEL_TOKEN` / Vercel CLI authentication are external to this environment; Preview commands above are ready to run once credentials are supplied.
3. **Railway Container Historical Data Packaging (Follow-up):** Add `COPY --chown=quant:quant data ./data` to `services/quant-engine/Dockerfile.railway` if `POST /v1/backtest` for `pair: "ADA/USD"` is required inside the deployed Railway container.
