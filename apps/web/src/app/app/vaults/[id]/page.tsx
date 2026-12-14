import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AdversarialDemoPanel } from "@/components/vault/adversarial-demo-panel";
import { QuantEngineStatus } from "@/components/strategy/quant-engine-status";
import { SlippageCalculator } from "@/components/strategy/slippage-calculator";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Shield } from "lucide-react";
import { mandateAdapter } from "@/lib/adapters";
import {
  getBudgetUtilizationPct,
  getRemainingTrades,
  isOracleFresh,
} from "@/lib/domain/policy-math";
import {
  formatAda,
  formatBps,
  formatDurationMs,
  formatUsd,
  formatUtcTimestamp,
  shortHash,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { AllocationBar } from "@/components/charts/allocation-bar";
import { SecurityControls } from "@/components/vault/security-controls";
import { TxCapabilityGate } from "@/components/vault/tx-capability-gate";
import { TxReviewPanel } from "@/components/vault/tx-review-panel";

export function generateStaticParams() {
  return mandateAdapter.getVaults().map((v) => ({ id: v.id }));
}

export default async function VaultDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const vault = mandateAdapter.getVaultById(id);
  if (!vault) notFound();

  const allVaults = mandateAdapter.getVaults();
  const vaultActivity = mandateAdapter.getActivity(vault.id);
  const nowMs = mandateAdapter.referenceNowMs;
  const isPending = vault.datum.status.tag === "PendingRebalance";
  const oracleCheck = isOracleFresh(
    vault.oracleDatum,
    vault.datum.policy.max_oracle_age_ms,
    nowMs,
  );
  const budgetPct = getBudgetUtilizationPct(vault.datum);
  const remainingTrades = getRemainingTrades(vault.datum);

  return (
    <div className="space-y-8">
      {/* Vault Switcher + Header */}
      <div className="space-y-4 border-b border-border-subtle pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/app"
            className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Overview
          </Link>
          <div className="flex flex-wrap items-center gap-1.5">
            {allVaults.map((v) => (
              <Link
                key={v.id}
                href={`/app/vaults/${v.id}`}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  v.id === vault.id
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border-subtle bg-surface text-fg-secondary hover:bg-subtle"
                }`}
              >
                {v.offerAsset.ticker}/{v.askAsset.ticker}
              </Link>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
                {vault.name}
              </h1>
              <Badge variant={isPending ? "warning" : "positive"}>
                {vault.datum.status.tag}
              </Badge>
            </div>
            <p className="font-mono text-xs text-fg-muted">
              Thread NFT: {shortHash(vault.threadNftPolicy, 8, 4)}.
              {shortHash(vault.threadNftName, 8, 6)} · Nonce {vault.datum.nonce}{" "}
              · Policy v{vault.datum.policy_version}
            </p>
          </div>

          <Link
            href={`/app/vaults/${vault.id}/policies`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border-strong bg-surface px-3.5 text-xs font-medium text-fg-primary hover:bg-subtle"
          >
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            Configure Agent Policies
          </Link>
        </div>
      </div>

      <Tabs defaultValue="overview" key={vault.id}>
        <TabsList
          aria-label="Vault details"
          className="flex flex-wrap justify-start"
        >
          {[
            "Overview",
            "Policy & Invariants",
            "Strategy & Backtest",
            "Adversarial Simulator",
            "Activity",
          ].map((label) => (
            <TabsTrigger
              key={label}
              value={label.split(" ")[0].toLowerCase()}
              className="py-3 text-sm data-[state=active]:text-brand data-[state=active]:after:bg-brand"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="space-y-6 pt-6">
          {/* Custody Segregation Strip: Vault Free vs Escrow Committed */}
          <section
            aria-label="Vault custody and budget summary"
            className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="bg-surface p-5 space-y-1">
              <span className="text-xs text-fg-muted">
                Held in Vault (Free Capital)
              </span>
              <div className="font-mono text-xl font-semibold tabular-nums text-fg-primary">
                {formatUsd(vault.demoVaultFreeValueUsd)}
              </div>
              <span className="text-[11px] text-fg-muted">
                Available for owner emergency withdraw
              </span>
            </div>

            <div className="bg-surface p-5 space-y-1">
              <span className="text-xs text-fg-muted">
                Committed to Pending Order
              </span>
              <div
                className={`font-mono text-xl font-semibold tabular-nums ${
                  vault.demoEscrowCommittedValueUsd > 0
                    ? "text-[var(--status-warning)]"
                    : "text-fg-primary"
                }`}
              >
                {formatUsd(vault.demoEscrowCommittedValueUsd)}
              </div>
              <span className="text-[11px] text-fg-muted">
                {isPending
                  ? "Locked in the pending order"
                  : "No active escrow commitment"}
              </span>
            </div>

            <div className="bg-surface p-5 space-y-1">
              <span className="text-xs text-fg-muted">
                Daily Capital Budget
              </span>
              <div className="font-mono text-xl font-semibold tabular-nums text-fg-primary">
                {budgetPct.toFixed(0)}%{" "}
                <span className="text-xs font-normal text-fg-muted">used</span>
              </div>
              <span className="font-mono text-[11px] text-fg-muted">
                {formatAda(vault.datum.lovelace_used, 0)} /{" "}
                {formatAda(vault.datum.policy.max_daily_lovelace, 0)}
              </span>
            </div>

            <div className="bg-surface p-5 space-y-1">
              <span className="text-xs text-fg-muted">
                Remaining Trades &amp; Oracle
              </span>
              <div className="font-mono text-xl font-semibold tabular-nums text-fg-primary">
                {remainingTrades} / {vault.datum.policy.max_trades_per_day}
              </div>
              <span
                className={`font-mono text-[11px] ${
                  oracleCheck.fresh
                    ? "text-[var(--status-positive)]"
                    : "text-[var(--status-critical)]"
                }`}
              >
                Oracle seq #{vault.oracleDatum.sequence} ·{" "}
                {oracleCheck.fresh
                  ? `Fresh (${Math.round(oracleCheck.ageMs / 1000)}s)`
                  : `Stale (${Math.round(oracleCheck.ageMs / 1000)}s)`}
              </span>
            </div>
          </section>

          {/* Asset Breakdown */}
          <section
            aria-labelledby="vault-balances-heading"
            className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2
                  id="vault-balances-heading"
                  className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
                >
                  Vault Balances vs. Pending Escrow
                </h2>
                <p className="text-xs text-fg-muted">
                  Directed pair {vault.offerAsset.ticker} -&gt;{" "}
                  {vault.askAsset.ticker} · Fixed decimals (
                  {vault.offerAsset.decimals} / {vault.askAsset.decimals})
                </p>
              </div>
            </div>
            <AllocationBar holdings={vault.holdings} />
          </section>

          <details className="rounded-xl border border-border-subtle bg-surface p-5">
            <summary className="cursor-pointer text-sm font-medium">
              Transaction inspector &amp; unsigned previews
            </summary>
            <div className="mt-4 space-y-4">
              {/* Fail-Closed Transaction Capability Gate */}
              <TxCapabilityGate
                action="SubmitRebalance"
                vault={vault}
                referenceNowMs={nowMs}
              />

              {/* M05-C Transaction Review (Lifecycle + M02-D Escrow) */}
              <TxReviewPanel
                vault={vault}
                actions={[
                  "Deposit",
                  "SubmitRebalance",
                  "SettleRebalance",
                  "CancelRebalance",
                  "RevokeAgent",
                  "EmergencyWithdraw",
                  "CloseVault",
                ]}
              />
            </div>
          </details>
        </TabsContent>
        <TabsContent value="policy" className="space-y-6 pt-6">
          <section
            aria-labelledby="datum-summary-heading"
            className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
          >
            <h2
              id="datum-summary-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Vault state
            </h2>
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-fg-muted">Owner Credential</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  VK · {shortHash(vault.datum.owner.hash, 10, 6)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Agent Credential</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {vault.datum.agent
                    ? `AgentKey · ${shortHash(vault.datum.agent.key, 8, 6)}`
                    : "None (Revoked)"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-fg-muted">Immutable Payout Address</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-primary">
                  {vault.datum.payout}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Max Slippage</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {vault.datum.policy.max_slippage_bps} bps (
                  {formatBps(vault.datum.policy.max_slippage_bps)})
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Max Oracle Age</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {formatDurationMs(vault.datum.policy.max_oracle_age_ms)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Max Trade Cap (ABI v3)</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {formatAda(vault.datum.policy.max_trade_lovelace)} ·{" "}
                  {formatBps(vault.datum.policy.max_trade_bps)} of offer inv.
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Persistent Cooldown (ABI v3)</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {formatDurationMs(vault.datum.policy.cooldown_ms)} · Last end:{" "}
                  {vault.datum.last_execution_end_ms !== null
                    ? formatUtcTimestamp(vault.datum.last_execution_end_ms)
                    : "None"}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Budget UTC Day</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  Day #{vault.datum.budget_day} · ABI v{vault.datum.version}
                </dd>
              </div>
            </dl>
          </section>

          <SecurityControls vault={vault} referenceNowMs={nowMs} />
        </TabsContent>
        <TabsContent value="strategy" className="space-y-6 pt-6">
          <p className="text-sm text-fg-muted">
            These strategy tools use shared test data.{" "}
            <Link className="text-brand underline" href="/app/strategy">
              View strategy and proposals
            </Link>
          </p>
          <QuantEngineStatus />
          <SlippageCalculator />
        </TabsContent>
        <TabsContent value="adversarial" className="pt-6">
          <AdversarialDemoPanel vault={vault} referenceNowMs={nowMs} />
        </TabsContent>
        <TabsContent value="activity" className="pt-6">
          <section
            aria-labelledby="vault-activity-heading"
            className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2
                id="vault-activity-heading"
                className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
              >
                Vault Transition History
              </h2>
              <Link
                href="/app/activity"
                className="text-xs text-fg-secondary hover:text-fg-primary"
              >
                All Activity -&gt;
              </Link>
            </div>
            {vaultActivity.length === 0 ? (
              <p className="text-xs text-fg-muted">
                No demo transitions recorded for this vault.
              </p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {vaultActivity.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-3 first:pt-0 last:pb-0 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-fg-primary">
                        {ev.action} (nonce {ev.nonceAfter})
                      </span>
                      <span className="font-mono text-[11px] text-fg-muted">
                        {formatUtcTimestamp(ev.timestampMs)}
                      </span>
                    </div>
                    <p className="text-fg-secondary">{ev.summary}</p>
                    <p className="font-mono text-[11px] text-fg-muted">
                      {ev.assetDelta}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
