# MANDATE

**[Interactive Demo Sandbox](https://mandate-vault.vercel.app/app)** · **Official website** · [https://mandate-vault.vercel.app/](https://mandate-vault.vercel.app/) · [Quant Engine health](https://mandate-vault.vercel.app/api/quant/health) - **Pitch Deck (PDF):** [MANDATE-Pitch-Deck.pdf](docs/MANDATE-Pitch-Deck.pdf)

MANDATE provides smart vaults for delegated spot rebalancing on Cardano. An owner sets limits, funds the vault and can revoke an agent. The agent can propose a bounded rebalance. On-chain checks bind the order to the vault, its policy version and an authenticated oracle. Assets committed to an order can return through settlement or authorized cancellation.

## Architecture

| Component | Role |
| --- | --- |
| `on-chain/` · Aiken | Vault ABI v4, Thread NFT, authenticated oracle and escrow lifecycle. Produces the CIP-57 blueprint. |
| `off-chain/` · MeshJS | Builds transactions from the blueprint. Includes Reference Scripts support and the **SIMULATED DEX** adapter used in Yaci. |
| `apps/web/` · Next.js | Vault workflow, eight-step demo and read-only CIP-30 review. The preparation endpoint produces unsigned transactions only in the explicitly enabled local Yaci environment. |
| `services/quant-engine/` · FastAPI | Advisory-only proposals and fixture-based backtests. Authenticated snapshot ingestion uses HMAC V2 and persistent SQLite cursors. |
| `devnet/` · Yaci DevKit | Disposable Cardano network for end-to-end testing, magic 42. |

## Run locally

Use Node 22.12+ from the Node 22 line or Node 24, npm, Aiken 1.1.24, just 1.55.1, and Python 3.12. Use native Yaci DevKit 0.12.0 for the strict integration suite.

```bash
git clone https://github.com/MTheMoneyApe/MANDATE.git
cd MANDATE
git switch main
npm --prefix off-chain ci
npm --prefix apps/web ci
just build
just frontend
```

Open `http://127.0.0.1:3000/app` and use the Demo Tour for the eight-step vault walkthrough. **DEMO** uses labeled fixtures. **YACI** runs the lifecycle against a local node and **SIMULATED DEX** escrow. **PREPROD** supports read-only review and has pending deployment gates. **UNAVAILABLE** indicates that the relevant backend could not be verified. Backend **LIVE** reports reachability only. [Demo walkthrough](docs/M07_WALLET_DEMO.md)

For a reproducible Yaci session, start the frontend with `MANDATE_ENABLE_YACI_PREPARE=1 just frontend` and run the test recipe in a second terminal. The suite needs serial execution because the faucet is shared. [Integrated Yaci recipe](docs/M06_INTEGRATED_E2E.md)

Run the advisory service separately for local review:

```bash
cd services/quant-engine
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
python -m pytest -q
uvicorn quant_engine.main:app --host 127.0.0.1 --port 3108
```

Set `MANDATE_QUANT_API_URL=http://127.0.0.1:3108` in the Next.js server environment. A running backend without an authenticated snapshot returns `HOLD` on proposal requests. [Quant configuration](services/quant-engine/.env.example) · [Web configuration](apps/web/.env.example)

## Security model

Each vault has a single Thread NFT and protected owner and payout fields. Agent actions are constrained by policy, freshness, slippage, cooldown and daily budgets. Settlement and cancellation bind the order to the correct escrow and vault. Revocation ends the agent's authority. Recovering a pending order still requires the authorized cancellation path.

The Quant Engine proposes actions for review. Its public health response carries no credentials. Keep HTTP credentials in server-only configuration and keep the HMAC key with the trusted publisher and the service. Provision a persistent volume for SQLite before enabling a verified publisher. Fixtures contain no live quotes. [Threat model](docs/THREAT_MODEL.md) · [Snapshot trust model](docs/M07_DATA_SECURITY.md)

## ABI v4 milestone evidence

The [M11G9 release candidate report (PR #30)](https://github.com/MTheMoneyApe/MANDATE/blob/integration/mandate-abi-v4-rc/docs/M11G9_ABI_V4_RELEASE_CANDIDATE.md) records 149 passing Aiken checks (0 errors, 0 warnings), 15 confirmed E2E Yaci lifecycle transactions on a simulated DEX, 3/3 adversarial on-chain rejections on `vault.ak` with the vault UTxO preserved, and 365 days of real ADA/USD historical data (synthetic: false). These are release-candidate milestone results across branches, not a fresh regression run on main.

The web app is an interactive demo sandbox. Signing and submission are disabled; Preprod and Mainnet execution remain locked pending live oracle and Minswap verification.

## Evidence and deployment limits

The [hackathon demonstration](docs/M08_FINAL_RELEASE.md) runs the vault lifecycle on local Yaci with a **SIMULATED DEX**. Minswap integration remains unverified. The public website does not sign or submit transactions. Mainnet is disabled.

**Preprod deployment remains NO-GO.** The [unsigned preflight](docs/M11_PREPROD_REMOTE.md) uses Demeter’s Blockfrost-compatible API for chain data and can use Demeter Ogmios v6 for evaluation without a local node. On 13 December 2026 the operator authenticated both services from WSL2 and observed the same block hash and slot, with a tip age of 28 seconds. The owner wallet held 10,000 tADA in one confirmed UTxO at that check.

The operator subsequently verified seven distinct UTxOs during an unsigned Preprod rehearsal and completed the [historical fee audit](docs/M11_WITNESS_FEES.md) in WSL2. All five bodies used a synthetic observation and must never be signed. [Deployment readiness](docs/M11_DEPLOYMENT_READINESS.md) remains blocked on an authenticated market source, fresh checks, local wallet review, staged recovery and separate approval.

Next steps include wallet-extension QA, verification of the market publisher and independent testing of settlement and cancellation before any real DEX integration.
