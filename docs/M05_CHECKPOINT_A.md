# MANDATE · M05 Checkpoint A · Frontend Foundation & Design System

## Baseline & Ownership

- **Repository:** `MTheMoneyApe/MANDATE`
- **Base branch / SHA:** `main` @ `901d4b22328d1512377b8f297d491865ab3a215c`
- **Working branch:** `feat/m05a-frontend-foundation`
- **File ownership:** Exclusively inside `apps/web/` and `docs/M05_CHECKPOINT_A.md`. No changes were made to `on-chain/`, `off-chain/`, `devnet/`, `experiments/`, `spec/`, or root configuration files (`Justfile`, `.env`, `.gitignore`).

## Architecture & Stack

- **Framework:** Next.js 16.5.1 (App Router) · React 19.3.1 · TypeScript 5 (`strict: true`, `ES2022`)
- **Styling:** Tailwind CSS v4 with institutional Swiss CSS custom properties in `apps/web/src/app/globals.css` supporting dark and light modes (`ThemeProvider` using `useSyncExternalStore` + `localStorage` + `prefers-color-scheme`)
- **Accessible Primitives:** `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-tooltip`, `@radix-ui/react-switch`, plus semantic HTML, skip-to-content link, `:focus-visible` outlines, and ARIA landmarks
- **Charts:** `recharts` (Portfolio Valuation area chart, Oracle Observations vs. Rebalance Bands line chart) + custom tabular segmented `AllocationBar`
- **Icons:** `lucide-react`
- **Testing & A11y:** Vitest 5 + React Testing Library + `jsdom` + `axe-core`

## M01 ABI Alignment & Replaceable Adapters

- `apps/web/src/lib/types/m01.ts` mirrors `experiments/m01-vault/lib/model.ak` and `docs/M01_VAULT_SPEC.md` (`AssetId`, `AgentCredential`, `OracleReference`, `OracleDatum`, `VaultPolicy`, `PendingOrder`, `VaultStatus`, `VaultDatum`, `RebalanceIntent`, `VaultActionType`, `ThreadActionType`). Arbitrary-precision quantities are stored as decimal strings and evaluated with `bigint`.
- `apps/web/src/lib/domain/policy-math.ts` implements the exact M01 `mandatory_min_out_atoms` BigInt ceiling formula (`(n + d - 1n) / d`), oracle freshness verification (`observed_at_ms <= now` and `age <= max_oracle_age_ms`), and `VaultPolicy` validation bounds.
- `apps/web/src/lib/adapters/interface.ts` defines the replaceable `MandateDataAdapter` contract, implemented by `MockMandateAdapter` (`apps/web/src/lib/adapters/mock-adapter.ts`) backed by deterministic static `DEMO DATA` fixtures (`mock-data.ts`).
- `apps/web/src/lib/types/wallet.ts` defines a future-ready `WalletAdapter` interface prepared for CIP-30 + MeshJS integration without enabling blockchain writes or simulating live wallet signatures.

## Implemented Routes

| Route | Purpose | Key Features |
|---|---|---|
| `/` | Landing | Hero (`Your capital. Your rules. Autonomous execution.`), supporting copy, `Launch App` & `How it works` CTAs, 5-layer `ArchitectureFlow` (User, Financial Policies, Quant Engine, Smart Vault, Cardano), M01 security guarantees, dark/light toggle. |
| `/app` | Application Dashboard | Persistent `DEMO DATA` banner, Portfolio Value (`PortfolioChart`), Asset Allocation & Custody Split (`AllocationBar`), Smart Vaults table (Idle / PendingRebalance / Revoked), Daily Capital Budget, Remaining Tx Allowance, Last Rebalance, Pending Proposals, Recent Activity. |
| `/app/vaults/new` | Create Vault | 6-step `CreateVaultWizard` (1. Connect Wallet Demo Flow -> 2. Select Assets -> 3. Financial Policies with M01 validation -> 4. Agent Permissions with Owner != Agent check -> 5. Review -> 6. Local Unsigned `CreateVault` Payload Preview). |
| `/app/vaults/[id]` | Vault Details | Explicit custody split (**Held in Vault (Free Capital)** vs **Committed to Pending Order (Escrow)**), `SecurityControls` (Revoke Agent modal, Emergency Withdraw modal, Pending Order warning, and 7-mode Security State Inspector covering Policy Violation, Agent Expired, Budget Exhausted, Oracle Stale, Tx Pending, and Tx Failed), M01 `VaultDatum` viewer. |
| `/app/vaults/[id]/policies` | Agent Policies | `PolicyEditor` enforcing M01 `UpdatePolicy` invariants (locked while `PendingRebalance`, preserves daily counters even if limits are lowered), Agent Credential scope, and Pinned Oracle Reference. |
| `/app/strategy` | Strategy & Quant Engine | Zero-key Quant Engine overview, `StrategyChart` (oracle feed vs. target bands), 30-observation history gate (`HOLD / INSUFFICIENT_HISTORY`), Rebalance Proposal queue, and interactive M01 Slippage Ceiling Verifier preloaded with the spec vector (`120 tADA * 163/250 * 0.99 = 77,457,600` atoms). |
| `/app/activity` | Activity Ledger | Filterable audit trail by status and vault with expandable rows showing nonce/policy version progression, oracle sequence, asset deltas, and M01 invariant notes. |

## Verification Results

All checks executed inside `apps/web/`:

| Check | Command | Result |
|---|---|---|
| Dependency install | `npm install` | Exit 0 (0 vulnerabilities) |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | Exit 0 (0 errors) |
| Lint | `npm run lint` (`eslint`) | Exit 0 (0 errors, 0 warnings) |
| Unit, Component & A11y Tests | `npm run test` (`vitest run`) | Exit 0 (**4/4 files, 9/9 tests passed**, including `axe-core` zero-violation checks on Landing, Dashboard, CreateVaultWizard, and SecurityControls) |
| Production Build | `npm run build` (`next build`) | Exit 0 (16 static/partial-prerender routes built cleanly) |
| Browser & Responsive Checks | Production server on `http://127.0.0.1:3000` tested at **360px, 390px, 768px, 1440px** | HTTP 200 on all 7 routes, **0 console errors**, **0px horizontal overflow** across all 4 widths on `/` and `/app`, dark/light mode toggle verified |

## Preview Deployment Status & Local Execution

- **Vercel Preview Deployment:** Unavailable in this environment (`vercel` CLI is not installed and `VERCEL_TOKEN` is not configured). No production domain was touched.
- **Local Execution Instructions:**
  ```bash
  cd apps/web
  npm install
  npm run dev
  # Open http://localhost:3000
  ```
- **Production Verification Locally:**
  ```bash
  cd apps/web
  npm run typecheck && npm run lint && npm run test && npm run build && npm run start
  ```

## Known Limitations (Intentional for M05 Checkpoint A)

1. **No Live Blockchain Connectivity:** All balances, valuations, oracle feeds, proposals, and activity events are static `DEMO DATA` fixtures via `MockMandateAdapter`.
2. **No CIP-30 Signing or MeshJS Submission:** Wallet connection in `/app/vaults/new` and action dialogs (`RevokeAgent`, `EmergencyWithdraw`, `UpdatePolicy`) generate unsigned local JSON previews only.
3. **No Live Quant Engine Backend:** Proposals and observation counts in `/app/strategy` are static fixtures demonstrating M01/M04 eligibility and `HOLD / INSUFFICIENT_HISTORY` states.
4. **No Vercel Preview URL:** Requires Vercel CLI/token or GitHub-Vercel project integration to publish an isolated preview deployment.
