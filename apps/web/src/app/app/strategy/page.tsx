import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, Cpu } from "lucide-react";
import { mandateAdapter } from "@/lib/adapters";
import {
  getAvailableDailyLovelace,
  getRemainingCooldownMs,
  isOracleFresh,
} from "@/lib/domain/policy-math";

import {
  formatAda,
  formatAtoms,
  formatBps,
  formatDurationMs,
  formatRelativeAge,
  formatUsd,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { StrategyChart } from "@/components/charts/strategy-chart";
import { SlippageCalculator } from "@/components/strategy/slippage-calculator";
import { SimulatedDexPanel } from "@/components/strategy/simulated-dex-panel";
import { QuantEngineStatus } from "@/components/strategy/quant-engine-status";

export const metadata: Metadata = {
  title: "Strategy & Quant Engine",
  description:
    "Review advisory proposals, trading costs and ABI v4 vault limits in the demo.",
};

export default function StrategyPage() {
  const vaults = mandateAdapter.getVaults();
  const proposals = mandateAdapter.getProposals();
  const observations = mandateAdapter.getOracleObservations("vault-ada-usdm-01");
  const nowMs = mandateAdapter.referenceNowMs;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
              Quantitative Engine &amp; Strategy
            </h1>
          </div>
          <p className="text-sm text-fg-muted">
            Off-chain Quant Engine proposals optimize spot allocation by risk,
            expected return, and costs (requiring at least 30 observations).
            On-chain VaultPolicy enforces slippage, max trade size, daily
            capital budget, batcher fee bounds, and oracle freshness — not fixed
            target weights. Demo orders use a simulated exchange, with no live
            Minswap execution.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface px-3 py-1.5 text-xs">
          <Cpu className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
          <span className="font-mono text-fg-secondary">
            Vault ABI v4 · advisoryOnly: true
          </span>
        </div>
      </div>

      {/* Live M04 Quant Engine API Client Status */}
      <QuantEngineStatus />

      {/* Vault checks */}
      <section
        aria-labelledby="vault-checks-heading"
        className="rounded-lg border border-border-subtle bg-surface overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
          <div>
            <h2
              id="vault-checks-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Vault limits and order checks
            </h2>
            <p className="text-xs text-fg-muted">
              Cooldown remaining, available daily budget, agent validity, oracle
              freshness, and free vs. committed escrow capital.
            </p>
          </div>

        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                <th className="px-5 py-3 font-medium">Vault</th>
                <th className="px-3 py-3 font-medium">Cooldown</th>
                <th className="px-3 py-3 font-medium">Available Budget</th>
                <th className="px-3 py-3 font-medium">Agent Validity</th>
                <th className="px-3 py-3 font-medium">Oracle Freshness</th>
                <th className="px-5 py-3 font-medium text-right">
                  Free / Committed
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle tabular-nums">
              {vaults.map((v) => {
                const remCooldown = getRemainingCooldownMs(v.datum, nowMs);
                const availBudget = getAvailableDailyLovelace(v.datum);
                const oracleCheck = isOracleFresh(
                  v.oracleDatum,
                  v.datum.policy.max_oracle_age_ms,
                  nowMs
                );
                const agentActive =
                  v.datum.agent !== null &&
                  v.datum.agent.valid_until_ms > nowMs;

                return (
                  <tr key={v.id}>
                    <td className="px-5 py-3">
                      <Link
                        href={`/app/vaults/${v.id}`}
                        className="font-medium text-fg-primary hover:underline"
                      >
                        {v.name}
                      </Link>
                      <div className="font-mono text-[11px] text-fg-muted">
                        Max {formatBps(v.datum.policy.max_trade_bps)} offer ·{" "}
                        {v.datum.policy.max_trades_per_day - v.datum.trades_used}{" "}
                        trades left
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono">
                      {remCooldown > 0 ? (
                        <Badge variant="warning">
                          {formatDurationMs(remCooldown)} left
                        </Badge>
                      ) : (
                        <Badge variant="positive">Ready</Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-fg-primary">
                      {formatAda(availBudget, 0)}
                    </td>
                    <td className="px-3 py-3">
                      {agentActive ? (
                        <Badge variant="positive">Active</Badge>
                      ) : (
                        <Badge variant="critical">
                          {v.datum.agent ? "Expired" : "Revoked"}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono">
                      {oracleCheck.fresh ? (
                        <Badge variant="positive">
                          Fresh ({Math.round(oracleCheck.ageMs / 1000)}s)
                        </Badge>
                      ) : (
                        <Badge variant="critical">
                          Stale ({Math.round(oracleCheck.ageMs / 1000)}s)
                        </Badge>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right font-mono">
                      <div className="text-fg-primary">
                        {formatUsd(v.demoVaultFreeValueUsd)} free
                      </div>
                      <div className="text-[11px] text-fg-muted">
                        {formatUsd(v.demoEscrowCommittedValueUsd)} committed
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Oracle Observations Chart */}
      <section
        aria-labelledby="oracle-chart-heading"
        className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="oracle-chart-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Authenticated Oracle Feed · ADA / USDM (Demo Sequence #4173–4182)
            </h2>
            <p className="text-xs text-fg-muted">
              Directed pair observations plotted against illustrative reference
              bands (demo only; not on-chain VaultPolicy target weights)
            </p>
          </div>
          <Badge variant="positive">42 / 30 Valid Observations</Badge>
        </div>
        <StrategyChart data={observations} pairLabel="ADA / USDM" />
      </section>

      {/* Proposals Queue */}
      <section aria-labelledby="proposal-queue-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            id="proposal-queue-heading"
            className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
          >
            Rebalance Proposal Evaluations
          </h2>
          <span className="font-mono text-[11px] text-fg-muted">
            3 EVALUATED · DEMO FIXTURES
          </span>
        </div>

        <div className="space-y-3">
          {proposals.map((prop) => (
            <div
              key={prop.id}
              className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/app/vaults/${prop.vaultId}`}
                      className="text-sm font-semibold text-fg-primary hover:underline"
                    >
                      {prop.vaultName}
                    </Link>
                    <span className="font-mono text-xs text-fg-muted">
                      {prop.offerTicker} -&gt; {prop.askTicker}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-fg-secondary max-w-3xl">
                    {prop.reason}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1.5">
                  {prop.status === "ELIGIBLE" && (
                    <Badge variant="positive">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ELIGIBLE INTENT
                    </Badge>
                  )}
                  {prop.status === "POLICY_VIOLATION" && (
                    <Badge variant="critical">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      POLICY VIOLATION
                    </Badge>
                  )}
                  {prop.status === "HOLD_INSUFFICIENT_HISTORY" && (
                    <Badge variant="warning">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      HOLD / INSUFFICIENT_HISTORY
                    </Badge>
                  )}
                  <span className="font-mono text-[11px] text-fg-muted">
                    {formatRelativeAge(prop.createdAtMs, nowMs)}
                  </span>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-border-subtle pt-3 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-fg-muted">History Gate</dt>
                  <dd className="mt-0.5 font-mono text-fg-primary">
                    {prop.observationCount} / {prop.minRequiredObservations} obs
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Ref. Drift (Demo)</dt>
                  <dd className="mt-0.5 font-mono text-fg-primary">
                    {formatBps(prop.currentDriftBps)}{" "}
                    <span className="text-fg-muted">
                      (ref. band {formatBps(prop.driftThresholdBps)})
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Proposed Size</dt>
                  <dd className="mt-0.5 font-mono text-fg-primary">
                    {prop.intent
                      ? `${formatAtoms(
                          prop.intent.offered_atoms,
                          prop.offerDecimals,
                          2
                        )} ${prop.offerTicker}`
                      : "— (No intent emitted)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Mandatory Min Net Out</dt>
                  <dd className="mt-0.5 font-mono text-fg-primary">
                    {prop.mandatoryMinOutAtoms
                      ? `${formatAtoms(
                          prop.mandatoryMinOutAtoms,
                          prop.askDecimals,
                          2
                        )} ${prop.askTicker}`
                      : "—"}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive M01 Slippage Verifier */}
      <SlippageCalculator />

      {/* M03-A Simulated DEX (CPMM) Quote & Settlement Simulator */}
      <SimulatedDexPanel />
    </div>
  );
}
