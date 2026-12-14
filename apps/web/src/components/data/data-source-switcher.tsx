"use client";

import { useDataSource } from "./data-source-provider";
import { Badge } from "@/components/ui/badge";

export function DataSourceSwitcher() {
  const { mode, status, setMode, isLoadingLive } = useDataSource();

  const statusVariant =
    status === "DEMO"
      ? "demo"
      : status === "LIVE"
        ? "positive"
        : status === "STALE"
          ? "warning"
          : "critical";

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

      {mode === "LIVE" && (
        <Badge
          variant={statusVariant}
          className="hidden sm:inline-flex font-mono"
        >
          {isLoadingLive ? "CHECKING..." : status}
        </Badge>
      )}
    </div>
  );
}
