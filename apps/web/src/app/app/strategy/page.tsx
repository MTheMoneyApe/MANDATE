import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, Cpu } from "lucide-react";
import { mandateAdapter } from "@/lib/adapters";
import { formatAtoms, formatBps, formatRelativeAge } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { StrategyChart } from "@/components/charts/strategy-chart";
import { SlippageCalculator } from "@/components/strategy/slippage-calculator";
import { QuantEngineStatus } from "@/components/strategy/quant-engine-status";

export const metadata: Metadata = {
  title: "Strategy & Quant Engine",
  description:
    "MANDATE Quantitative Engine proposals, 30-observation history gate, and M01 slippage enforcement (Demo Data).",
};

export default function StrategyPage() {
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
            <Badge variant="demo">DEMO DATA</Badge>
          </div>
          <p className="text-xs text-fg-muted">
            AI proposes. Cardano enforces. The quant engine holds zero private
            keys and emits typed RebalanceIntents or HOLD.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface px-3 py-1.5 text-xs">
          <Cpu className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
          <span className="font-mono text-fg-secondary">
            KEY ACCESS: NONE · HISTORY GATE: &gt;= 30 OBS
          </span>
        </div>
      </div>

      {/* Live M04 Quant Engine API Client Status */}
      <QuantEngineStatus />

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
              Directed pair observations plotted against target rebalance band
              thresholds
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
                  <dt className="text-fg-muted">Portfolio Drift</dt>
                  <dd className="mt-0.5 font-mono text-fg-primary">
                    {formatBps(prop.currentDriftBps)}{" "}
                    <span className="text-fg-muted">
                      (band {formatBps(prop.driftThresholdBps)})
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
    </div>
  );
}
