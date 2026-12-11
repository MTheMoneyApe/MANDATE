"use client";

import React, { useState } from "react";
import { Activity, Cpu, RefreshCw, ShieldAlert } from "lucide-react";
import { quantClient } from "@/lib/quant/client";
import type {
  QuantBacktestResponse,
  QuantHealthResponse,
} from "@/lib/quant/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function QuantEngineStatus() {
  const [health, setHealth] = useState<QuantHealthResponse | null>(null);
  const [backtest, setBacktest] = useState<QuantBacktestResponse | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [loadingBacktest, setLoadingBacktest] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  const handleCheckHealth = async () => {
    setLoadingHealth(true);
    setProbeError(null);
    try {
      const res = await quantClient.getHealth();
      setHealth(res);
    } catch (err) {
      setProbeError(
        err instanceof Error
          ? err.message
          : "Unable to probe /api/quant/health."
      );
    } finally {
      setLoadingHealth(false);
    }
  };

  const handleRunBacktest = async () => {
    setLoadingBacktest(true);
    setProbeError(null);
    try {
      const res = await quantClient.runBacktest({
        pair: "ADA/USDM",
        lookbackDays: 30,
        driftThresholdBps: 150,
      });
      setBacktest(res);
    } catch (err) {
      setProbeError(
        err instanceof Error
          ? err.message
          : "Unable to probe /api/quant/backtest."
      );
    } finally {
      setLoadingBacktest(false);
    }
  };

  const statusBadge = loadingHealth
    ? "CHECKING..."
    : health
      ? health.status
      : "UNAVAILABLE";

  return (
    <section
      aria-labelledby="quant-api-heading"
      className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="h-4 w-4 text-fg-muted" aria-hidden="true" />
            <h2
              id="quant-api-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              M04 Quant Engine API Client (Advisory-Only)
            </h2>
            <Badge
              variant={
                loadingHealth
                  ? "neutral"
                  : statusBadge === "LIVE"
                    ? "positive"
                    : statusBadge === "STALE"
                      ? "warning"
                      : "critical"
              }
            >
              {statusBadge}
            </Badge>
          </div>
          <p className="text-fg-muted">
            Server-side proxy for <code className="font-mono">GET /health</code>,{" "}
            <code className="font-mono">POST /v1/proposals</code>, and{" "}
            <code className="font-mono">POST /v1/backtest</code>. Proposals are
            strictly advisory and fail closed as{" "}
            <code className="font-mono">UNAVAILABLE</code> when offline — no
            synthetic backtest results are ever invented.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingHealth}
            onClick={() => void handleCheckHealth()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingHealth ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {loadingHealth ? "Checking..." : "Check /health"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingBacktest}
            onClick={() => void handleRunBacktest()}
          >
            <Activity
              className={`h-3.5 w-3.5 ${loadingBacktest ? "animate-pulse" : ""}`}
              aria-hidden="true"
            />
            {loadingBacktest ? "Probing..." : "Probe /v1/backtest"}
          </Button>
        </div>
      </div>

      {probeError && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3 py-2 text-[var(--status-critical)]"
        >
          Quant probe error: {probeError}
        </div>
      )}

      {!health && !backtest && !loadingHealth && !loadingBacktest && !probeError && (
        <div className="rounded-md border border-dashed border-border-subtle bg-canvas/60 px-4 py-3 text-fg-muted">
          Not probed yet. Click{" "}
          <strong className="text-fg-secondary">Check /health</strong> or{" "}
          <strong className="text-fg-secondary">Probe /v1/backtest</strong> to
          verify live M04 Quant Engine availability.
        </div>
      )}

      {health && (
        <div
          role={health.status === "UNAVAILABLE" ? "alert" : "status"}
          className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-canvas p-3"
        >
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <div className="font-mono font-medium text-fg-primary">
              /health -&gt; {health.status}
              {health.abiVersion ? ` · ABI ${health.abiVersion}` : ""}
            </div>
            <p className="text-fg-secondary">{health.reason}</p>
          </div>
        </div>
      )}

      {backtest && (
        <div className="rounded-md border border-border-subtle bg-canvas p-3 space-y-1">
          <div className="font-mono font-medium text-fg-primary">
            /v1/backtest -&gt; {backtest.status} (advisoryOnly=true)
          </div>
          <p className="text-fg-secondary">{backtest.reason}</p>
        </div>
      )}
    </section>
  );
}
