# MANDATE — M00B CP5 Architecture Decision Record

**Status:** M00B design closed; M01 GO for architecture/devnet prototype; M02 Preprod deployment NO-GO.  
**Date:** 2026-12-10  
**Evidence baseline:** PR #1 merged as `67d89f00bd18591357849c137ee5663620186894`. Source report commit `f35fff00e2139483153a78579f1777c0e7430044`.

## Evidence

- [ContractsLibrary feasibility](research/CONTRACTS_LIBRARY_FEASIBILITY.md)
- [Cloud infrastructure feasibility](research/CLOUD_INFRASTRUCTURE_FEASIBILITY.md)
- [CP1/CP3 command log](research/M00B_CP1_CP3_EVIDENCE.md)
- CP2/CP4: Gemini's corrected feasibility documents, supplied during review; **not yet committed to this repository**.
- Codex reported `just build`, TypeScript typecheck, `just test` PASS: 7 scaffold Aiken checks, 204 upstream Aiken checks and strict Yaci E2E 10/10 Vitest. No MANDATE-specific vault test or Preprod deployment was reported.
- Docker hello-world passed. GitHub Actions runner/configuration and Minswap batcher in Preprod remain **NOT VERIFIED**. Reports were inspected in GitHub; tests were not independently rerun in this review.

## ADR-001 — Product boundary

P0 = noncustodial **spot portfolio rebalancing through swaps**, personal policy-controlled vault. Active LP deposits/withdrawals and LP-token accounting are P1, not part of the promised MVP. No unaudited mainnet deployment, real funds, multi-DEX, token launch or marketplace in P0.

## ADR-002 — Libraries and compatibility

Use the scaffold unmodified as the baseline. For M01, prototype against exact ContractsLibrary references: Aiken v0.2.0 `14845802e638f57c1a241a667fcc3fda1ba042fe`, MeshJS 0.2.0 (monorepo `eb559f2e1267d5a6664d8832f7f3941a3fd016d5`), Aiken compiler v1.1.24, Plutus V3. Compare scaffold Aiken v0.1.0 reference `f0c7a3bba85ef7f03bac46b0ed697465236604e7`. Check ABI and parameterized script hashes before adopting any component. Reuse identity NFT, continuity, settings reference input and spending predicates only with targeted tests. Upstream is pre-audit.

## ADR-003 — Authorization boundary

Owner alone updates policies, rotates/revokes agent, invokes administrative recovery/close and controls delegation. Agent and keeper are untrusted: neither may enlarge its own limits, close the vault through an unintended path or direct funds to arbitrary recipients. Investigate extension composition versus wrapper. Explicitly model Smart Wallet admin `Close` behavior and differences between standard spend authorization and administrative authority.

## ADR-004 — Vault state and async orders

State: `Idle -> PendingRebalance -> Idle` via verified settlement or cancellation. Thread NFT **remains in the continuing vault UTxO** when submitting an external order. Only explicitly authorized trade capital plus required protocol fees goes to the DEX order UTxO. Pending state binds a unique order reference, authorized asset IDs/amount, price minimum, deadline, receiver, canceller and safe return datum. Revocation prevents new submissions, **not** automatic recovery of in-flight DEX orders. Verify return-to-script semantics and distinguish settled, cancelled, expired and stuck orders.

## ADR-005 — On-chain P0 controls and adversarial tests

- Owner-defined per-trade bps cap; independent max daily tx count and **cumulative daily capital budget** with explicit integer atomic denomination, window rollover, finite validity bounds and anti-replay.
- Oracle uses authenticated NFT/policy provenance **and verified update authorization**, exact ordered asset pair, rational numerator/denominator, decimal orientation, freshness and bounded deviation. No floats and no agent-provided truth source.
- Validate `min_amount_out` from authenticated price/slippage with safe integer rounding. Mandatory negative test: 120 tADA x 0.652, 1% slippage => at least 77.4576 quote units (assuming consistent decimals); order minimum 77.22 **must be rejected**.
- Test compromised agent/keeper, counterfeit Settings/Oracle references, modified continuing datum, missing Thread NFT, altered recipients, replay, double order, exhausted budget, cooldown bypass, cancel/settle collision, unauthorized close, oracle staleness and fee siphoning.
- Emergency withdrawal applies to currently vault-controlled assets; recovery of pending DEX funds is separate.

## ADR-006 — DEX adapter and fallback

Plan A = investigate Minswap V2 Preprod: actual pools, batcher liveness, OrderDatum, script receiver InlineDatum, cancellation, refunds and settlement. **No confirmed real integration yet.** Typed adapter provides quote, order intent, execution status and applicable settlement/cancellation but never replaces on-chain policy validation. Plan C = explicitly labelled **Preprod CPMM simulator** implemented in Aiken when external integration is blocked; new unreviewed code requires tests and security review and must never be described as a third-party DEX.

## ADR-007 — Quant engine

Python/FastAPI, EWMA volatility, cost-aware risk-targeting, anomaly fail-safe and honest walk-forward backtests. Engine only proposes structured intents; holds no signing keys or wallet access. Bind proposal to vault UTxO/state, nonce, policy snapshot, asset IDs/decimals, market time and expiry. All trade amounts integer atomic. Fewer than 30 price observations => `HOLD / INSUFFICIENT_HISTORY`. Define expected return and asset covariance estimators; **recompute benefit after policy clipping**. Avoid double-counting swap fee/price impact; include network/batcher costs. Static LP is contextual comparator, not evidence that P0 owns LP.

## ADR-008 — Cloud-first, CI and release gates

Codex Cloud/Antigravity primary; isolated Git branches and PRs. Writable temporary XDG/HOME for Aiken/Yaci and configured proxy/truststore where needed. Use `CARDANO_INIT_REQUIRE_DEVNET=1`; record skipped test counts as well as exit codes. GitHub Actions had 403 on permissions endpoint and no workflow: hosted CI **NOT VERIFIED**. For M02 Preprod, require own vault Aiken positive/negative tests, strict devnet E2E, DEX cancellation/settlement/recovery tests, measured ExUnits, safety review independent from author, and no open critical findings. Test assets only.

## Gates

- **M01 GO:** specify `VaultDatum`, actions/redeemers, credential and state transitions, global vs per-vault Settings, oracle schema, DEX order proof/settlement, threat model and extension-vs-wrapper decision; produce devnet-only prototype and verifiable tests on an isolated branch.
- **M02 Preprod NO-GO:** until vault-specific safety, DEX execution, recovery and independent review are demonstrated.
- Keep the official scaffold intact unless a minimal M01 experiment justifies a documented, isolated change. M01 begins from merged PR #1; no direct work on `main`.

**Ownership:** research and design decision. No security audit certification implied.
