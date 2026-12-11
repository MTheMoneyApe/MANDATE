"use client";

import { useDataSource } from "./data-source-provider";
import { Badge } from "@/components/ui/badge";

const STATUS_DESCRIPTIONS: Record<string, string> = {
  DEMO: "DEMO: Deterministic local fixtures (no live chain execution).",
  PREPROD: "PREPROD: Read-only Cardano Preprod testnet (signing disabled).",
  YACI: "YACI: Local Yaci DevKit devnet (isolated test wallets only).",
  STALE: "STALE: Cached Preprod snapshot older than freshness threshold.",
  UNAVAILABLE:
    "UNAVAILABLE: Fail-closed — Preprod provider unreachable, no silent mock fallback.",
};

export function DataSourceSwitcher() {
  const { mode, status, setMode, isLoadingLive } = useDataSource();

  const badgeLabel = isLoadingLive
    ? "CHECKING..."
    : status === "LIVE"
      ? "PREPROD"
      : status;

  const statusVariant = isLoadingLive
    ? "neutral"
    : status === "DEMO"
      ? "demo"
      : status === "LIVE"
        ? "positive"
        : status === "STALE"
          ? "warning"
          : "critical";

  const tooltip =
    STATUS_DESCRIPTIONS[badgeLabel] ??
    "Environment evidence status: DEMO, YACI, PREPROD, or UNAVAILABLE.";

  return (
    <div className="flex items-center gap-2">
      <div
        role="group"
        aria-label="Data source mode"
        className="inline-flex rounded-md border border-border-subtle bg-canvas p-0.5 text-[11px]"
      >
        <button
          type="button"
          aria-pressed={mode === "DEMO"}
          onClick={() => setMode("DEMO")}
          className={`rounded px-2 py-1 font-mono font-medium transition-colors cursor-pointer ${
            mode === "DEMO"
              ? "bg-accent text-accent-fg"
              : "text-fg-muted hover:text-fg-primary"
          }`}
        >
          DEMO
        </button>
        <button
          type="button"
          aria-pressed={mode === "LIVE"}
          onClick={() => setMode("LIVE")}
          className={`rounded px-2 py-1 font-mono font-medium transition-colors cursor-pointer ${
            mode === "LIVE"
              ? "bg-accent text-accent-fg"
              : "text-fg-muted hover:text-fg-primary"
          }`}
        >
          LIVE
        </button>
      </div>

      <span title={tooltip}>
        <Badge variant={statusVariant} className="inline-flex font-mono">
          {badgeLabel}
        </Badge>
      </span>
    </div>
  );
}
