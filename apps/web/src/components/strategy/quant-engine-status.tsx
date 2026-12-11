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

  const handleCheckHealth = async () => {
    setLoadingHealth(true);
    try {
      const res = await quantClient.getHealth();
      setHealth(res);
    } finally {
      setLoadingHealth(false);
    }
  };

  const handleRunBacktest = async () => {
    setLoadingBacktest(true);
    try {
      const res = await quantClient.runBacktest({
        pair: "ADA/USDM",
        lookbackDays: 90,
        driftThresholdBps: 150,
      });
      setBacktest(res);
    } finally {
      setLoadingBacktest(false);
    }
  };

  const statusBadge = health ? health.status : "UNAVAILABLE";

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
                statusBadge === "LIVE"
                  ? "positive"
                  : statusBadge === "STALE"
                    ? "warning"
                    : "critical"
              }
            >
              {health ? health.status : "NOT PROBED / UNAVAILABLE"}
            </Badge>
          </div>
          <p className="text-fg-muted">
            Server-side proxy for <code className="font-mono">GET /health</code>,{" "}
            <code className="font-mono">POST /v1/proposals</code>, and{" "}
            <code className="font-mono">POST /v1/backtest</code>. Proposals are
            advisory-only and subject to M01 client-side &amp; on-chain
            validation.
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
            Check /health
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={loadingBacktest}
            onClick={() => void handleRunBacktest()}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Probe /v1/backtest
          </Button>
        </div>
      </div>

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
          <p className="text-fg-secondary">{backtest.reason}
              {backtest.fixture && <span className="block">{backtest.fixture}</span>}
            </p>
        </div>
      )}
    </section>
  );
}
