import Link from "next/link";
import { ArrowUpRight, Plus, Shield, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { mandateAdapter } from "@/lib/adapters";
import {
  getBudgetUtilizationPct,
  getRemainingTrades,
  isOracleFresh,
} from "@/lib/domain/policy-math";
import {
  formatAda,
  formatRelativeAge,
  formatUsd,
  formatUtcTimestamp,
  shortHash,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { PortfolioChart } from "@/components/charts/portfolio-chart";
import { AllocationBar } from "@/components/charts/allocation-bar";
import { MarketReadinessPanel } from "@/components/vault/market-readiness-panel";

export default function DashboardPage() {
  const vaults = mandateAdapter.getVaults();
  const proposals = mandateAdapter.getProposals();
  const activity = mandateAdapter.getActivity().slice(0, 5);
  const history = mandateAdapter.getPortfolioHistory();
  const nowMs = mandateAdapter.referenceNowMs;

  const primaryVault = vaults[0];

  const totalPortfolioUsd = vaults.reduce(
    (sum, v) => sum + v.demoPortfolioValueUsd,
    0
  );
  const totalFreeUsd = vaults.reduce(
    (sum, v) => sum + v.demoVaultFreeValueUsd,
    0
  );
  const totalEscrowUsd = vaults.reduce(
    (sum, v) => sum + v.demoEscrowCommittedValueUsd,
    0
  );

  // Aggregate daily capital budget across vaults
  const dailyUsedLovelace = vaults.reduce(
    (sum, v) => sum + BigInt(v.datum.lovelace_used),
    0n
  );
  const dailyMaxLovelace = vaults.reduce(
    (sum, v) => sum + BigInt(v.datum.policy.max_daily_lovelace),
    0n
  );
  const dailyUsedPct =
    dailyMaxLovelace > 0n
      ? Number((dailyUsedLovelace * 10_000n) / dailyMaxLovelace) / 100
      : 0;

  const tradesUsedTotal = vaults.reduce((s, v) => s + v.datum.trades_used, 0);
  const tradesMaxTotal = vaults.reduce(
    (s, v) => s + v.datum.policy.max_trades_per_day,
    0
  );
  const remainingTradesTotal = Math.max(0, tradesMaxTotal - tradesUsedTotal);

  const pendingOrdersCount = vaults.filter(
    (v) => v.datum.status.tag === "PendingRebalance"
  ).length;
  const activeAgentsCount = vaults.filter(
    (v) => v.datum.agent !== null && v.datum.agent.valid_until_ms > nowMs
  ).length;

  // Combine holdings across all vaults by ticker for portfolio-level allocation
  const combinedHoldingsMap = new Map<
    string,
    {
      asset: (typeof primaryVault.holdings)[number]["asset"];
      vaultFreeAtoms: bigint;
      escrowCommittedAtoms: bigint;
      targetWeightPct: number;
    }
  >();

  for (const v of vaults) {
    for (const h of v.holdings) {
      const existing = combinedHoldingsMap.get(h.asset.ticker);
      if (existing) {
        existing.vaultFreeAtoms += BigInt(h.vaultFreeAtoms);
        existing.escrowCommittedAtoms += BigInt(h.escrowCommittedAtoms);
      } else {
        combinedHoldingsMap.set(h.asset.ticker, {
          asset: h.asset,
          vaultFreeAtoms: BigInt(h.vaultFreeAtoms),
          escrowCommittedAtoms: BigInt(h.escrowCommittedAtoms),
          targetWeightPct: h.targetWeightPct,
        });
      }
    }
  }

  const combinedHoldings = Array.from(combinedHoldingsMap.values()).map(
    (item) => ({
      asset: item.asset,
      vaultFreeAtoms: item.vaultFreeAtoms.toString(),
      escrowCommittedAtoms: item.escrowCommittedAtoms.toString(),
      targetWeightPct: item.targetWeightPct,
    })
  );

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border-subtle pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
              Portfolio Overview
            </h1>
            <Badge variant="demo">DEMO DATA</Badge>
          </div>
          <p className="text-xs text-fg-muted">
            Consolidated view of policy-controlled Cardano vaults. Figures are
            static M01 fixtures.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            href="/app/strategy"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3.5 text-xs font-medium text-fg-primary hover:bg-subtle"
          >
            Strategy Engine
          </Link>
          <Link
            href="/app/vaults/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3.5 text-xs font-medium text-accent-fg hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Create Vault
          </Link>
        </div>
      </div>

      {/* M11-G.6 Market Integration Readiness & Provenance */}
      <MarketReadinessPanel />

      {/* Primary KPI Strip */}
      <section
        aria-label="Key portfolio metrics"
        className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="bg-surface p-5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-fg-muted">Portfolio Value</span>
            <Badge variant="demo">DEMO</Badge>
          </div>
          <div className="font-mono text-2xl font-semibold tracking-[-0.03em] tabular-nums text-fg-primary">
            {formatUsd(totalPortfolioUsd)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-fg-muted tabular-nums">
            <span>Vault Free: {formatUsd(totalFreeUsd)}</span>
            {totalEscrowUsd > 0 && (
              <span className="text-[var(--status-warning)]">
                Escrow: {formatUsd(totalEscrowUsd)}
              </span>
            )}
          </div>
        </div>

        <div className="bg-surface p-5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-fg-muted">Vault &amp; Agent Status</span>
            {pendingOrdersCount > 0 ? (
              <Badge variant="warning">{pendingOrdersCount} Pending Order</Badge>
            ) : (
              <Badge variant="positive">All Idle</Badge>
            )}
          </div>
          <div className="font-mono text-2xl font-semibold tracking-[-0.03em] tabular-nums text-fg-primary">
            {activeAgentsCount}/{vaults.length}{" "}
            <span className="text-sm font-normal text-fg-muted">Active Agents</span>
          </div>
          <div className="text-[11px] text-fg-muted">
            {vaults.length} vaults configured · 1 revoked by owner
          </div>
        </div>

        <div className="bg-surface p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-fg-muted">Daily Capital Budget</span>
            <span className="font-mono text-[11px] text-fg-secondary tabular-nums">
              {dailyUsedPct.toFixed(1)}%
            </span>
          </div>
          <div className="font-mono text-lg font-semibold tracking-[-0.02em] tabular-nums text-fg-primary">
            {formatAda(dailyUsedLovelace, 0)}{" "}
            <span className="text-xs font-normal text-fg-muted">
              / {formatAda(dailyMaxLovelace, 0)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full bg-fg-primary"
              style={{ width: `${Math.min(100, dailyUsedPct)}%` }}
            />
          </div>
        </div>

        <div className="bg-surface p-5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-fg-muted">
              Remaining Tx Allowance
            </span>
            <span className="font-mono text-[11px] text-fg-muted">UTC Day</span>
          </div>
          <div className="font-mono text-2xl font-semibold tracking-[-0.03em] tabular-nums text-fg-primary">
            {remainingTradesTotal}{" "}
            <span className="text-sm font-normal text-fg-muted">
              of {tradesMaxTotal} left
            </span>
          </div>
          <div className="text-[11px] text-fg-muted">
            Last rebalance:{" "}
            {primaryVault.lastRebalanceAtMs
              ? formatRelativeAge(primaryVault.lastRebalanceAtMs, nowMs)
              : "Never"}
          </div>
        </div>
      </section>

      {/* Portfolio Chart + Allocation */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section
          aria-labelledby="portfolio-chart-heading"
          className="rounded-lg border border-border-subtle bg-surface p-5 lg:col-span-7 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="portfolio-chart-heading"
                className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
              >
                Portfolio Valuation (30D · Demo Fixture)
              </h2>
              <p className="text-xs text-fg-muted">
                Solid line: total value · Dashed line: free capital inside vault
                UTxOs
              </p>
            </div>
            <Badge variant="demo">DEMO DATA</Badge>
          </div>
          <PortfolioChart data={history} />
        </section>

        <section
          aria-labelledby="allocation-heading"
          className="rounded-lg border border-border-subtle bg-surface p-5 lg:col-span-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2
                id="allocation-heading"
                className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
              >
                Asset Allocation &amp; Custody Split
              </h2>
              <p className="text-xs text-fg-muted">
                Distinguishes free vault balances from committed escrow orders
              </p>
            </div>
          </div>
          <AllocationBar holdings={combinedHoldings} />
        </section>
      </div>

      {/* Managed Vaults Table */}
      <section
        aria-labelledby="vaults-list-heading"
        className="rounded-lg border border-border-subtle bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
          <div>
            <h2
              id="vaults-list-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Smart Vaults
            </h2>
            <p className="text-xs text-fg-muted">
              Inspect individual vault states, escrow commitments, and agent
              policies
            </p>
          </div>
          <Badge variant="demo">3 DEMO VAULTS</Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                <th className="px-5 py-3 font-medium">Vault / Pair</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Agent</th>
                <th className="px-4 py-3 font-medium">Daily Budget</th>
                <th className="px-4 py-3 font-medium">Trades Left</th>
                <th className="px-4 py-3 font-medium text-right">
                  Free / Escrow (Demo)
                </th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle tabular-nums">
              {vaults.map((vault) => {
                const isPending = vault.datum.status.tag === "PendingRebalance";
                const oracleFresh = isOracleFresh(
                  vault.oracleDatum,
                  vault.datum.policy.max_oracle_age_ms,
                  nowMs
                ).fresh;
                const budgetPct = getBudgetUtilizationPct(vault.datum);
                const tradesLeft = getRemainingTrades(vault.datum);

                return (
                  <tr
                    key={vault.id}
                    className="transition-colors hover:bg-subtle/40"
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/app/vaults/${vault.id}`}
                        className="font-medium text-fg-primary hover:underline"
                      >
                        {vault.name}
                      </Link>
                      <div className="mt-0.5 font-mono text-[11px] text-fg-muted">
                        Nonce {vault.datum.nonce} · Policy v
                        {vault.datum.policy_version}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isPending ? (
                          <Badge variant="warning">PendingRebalance</Badge>
                        ) : (
                          <Badge variant="positive">Idle</Badge>
                        )}
                        {!oracleFresh && (
                          <Badge variant="critical">Oracle Stale</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {vault.datum.agent ? (
                        <div>
                          <span className="font-mono text-fg-primary">
                            {shortHash(vault.datum.agent.key, 6, 4)}
                          </span>
                          <div className="text-[11px] text-fg-muted">
                            Exp:{" "}
                            {formatUtcTimestamp(
                              vault.datum.agent.valid_until_ms
                            ).slice(0, 10)}
                          </div>
                        </div>
                      ) : (
                        <Badge variant="neutral">Revoked (None)</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-fg-primary">
                        {budgetPct.toFixed(0)}% used
                      </div>
                      <div className="text-[11px] text-fg-muted">
                        {formatAda(vault.datum.lovelace_used, 0)} /{" "}
                        {formatAda(vault.datum.policy.max_daily_lovelace, 0)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-fg-primary">
                      {tradesLeft} / {vault.datum.policy.max_trades_per_day}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono">
                      <div className="text-fg-primary">
                        {formatUsd(vault.demoVaultFreeValueUsd)}
                      </div>
                      {vault.demoEscrowCommittedValueUsd > 0 ? (
                        <div className="text-[11px] text-[var(--status-warning)]">
                          +{formatUsd(vault.demoEscrowCommittedValueUsd)} escrow
                        </div>
                      ) : (
                        <div className="text-[11px] text-fg-muted">
                          $0.00 escrow
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/app/vaults/${vault.id}/policies`}
                          className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-1 text-[11px] font-medium text-fg-secondary hover:bg-subtle hover:text-fg-primary"
                        >
                          <Shield className="h-3 w-3" aria-hidden="true" />
                          Policies
                        </Link>
                        <Link
                          href={`/app/vaults/${vault.id}`}
                          className="inline-flex items-center gap-1 rounded bg-subtle px-2 py-1 text-[11px] font-medium text-fg-primary hover:bg-border-subtle"
                        >
                          Inspect
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending Proposals + Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="proposals-heading"
          className="rounded-lg border border-border-subtle bg-surface"
        >
          <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
            <div>
              <h2
                id="proposals-heading"
                className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
              >
                Pending Proposals (Quant Engine)
              </h2>
              <p className="text-xs text-fg-muted">
                AI proposes intents; M01 policies gate admission
              </p>
            </div>
            <Link
              href="/app/strategy"
              className="text-xs font-medium text-fg-secondary hover:text-fg-primary"
            >
              View Strategy -&gt;
            </Link>
          </div>

          <div className="divide-y divide-border-subtle">
            {proposals.map((prop) => (
              <div key={prop.id} className="p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-fg-primary">
                    {prop.vaultName}
                  </span>
                  {prop.status === "ELIGIBLE" && (
                    <Badge variant="positive">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Eligible Intent
                    </Badge>
                  )}
                  {prop.status === "POLICY_VIOLATION" && (
                    <Badge variant="critical">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      Policy Violation
                    </Badge>
                  )}
                  {prop.status === "HOLD_INSUFFICIENT_HISTORY" && (
                    <Badge variant="warning">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      HOLD · History ({prop.observationCount}/
                      {prop.minRequiredObservations})
                    </Badge>
                  )}
                </div>
                <p className="text-fg-secondary leading-relaxed">
                  {prop.reason}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="recent-activity-heading"
          className="rounded-lg border border-border-subtle bg-surface"
        >
          <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
            <div>
              <h2
                id="recent-activity-heading"
                className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
              >
                Recent Activity
              </h2>
              <p className="text-xs text-fg-muted">
                Latest vault transitions and policy rejections (Demo)
              </p>
            </div>
            <Link
              href="/app/activity"
              className="text-xs font-medium text-fg-secondary hover:text-fg-primary"
            >
              Full Ledger -&gt;
            </Link>
          </div>

          <div className="divide-y divide-border-subtle">
            {activity.map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-3 p-4 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-fg-primary">
                      {ev.action}
                    </span>
                    <span className="text-fg-muted">·</span>
                    <span className="truncate text-fg-secondary">
                      {ev.vaultName}
                    </span>
                  </div>
                  <p className="text-fg-muted">{ev.summary}</p>
                </div>
                <div className="shrink-0 text-right space-y-1">
                  <Badge
                    variant={
                      ev.status === "DEMO_CONFIRMED"
                        ? "positive"
                        : ev.status === "DEMO_PENDING"
                          ? "warning"
                          : "critical"
                    }
                  >
                    {ev.status.replace("_", " ")}
                  </Badge>
                  <div className="font-mono text-[11px] text-fg-muted">
                    {formatRelativeAge(ev.timestampMs, nowMs)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
