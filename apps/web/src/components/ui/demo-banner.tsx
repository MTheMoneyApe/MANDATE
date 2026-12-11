"use client";

import { AlertTriangle, Info, Loader2, ShieldCheck } from "lucide-react";
import { Badge } from "./badge";
import { useOptionalDataSource } from "@/components/data/data-source-provider";

export function DemoBanner({ compact = false }: { compact?: boolean }) {
  const dataSource = useOptionalDataSource();
  const mode = dataSource?.mode ?? "DEMO";
  const status = dataSource?.status ?? "DEMO";
  const isLoadingLive = dataSource?.isLoadingLive ?? false;

  const isLiveMode = mode === "LIVE";
  const isUnavailable = isLiveMode && !isLoadingLive && status === "UNAVAILABLE";
  const isLiveReady = isLiveMode && !isLoadingLive && status === "LIVE";

  const bannerTone = isUnavailable
    ? "border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] text-[var(--status-critical)]"
    : isLiveReady
      ? "border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] text-[var(--status-positive)]"
      : isLiveMode && isLoadingLive
        ? "border-border-subtle bg-subtle text-fg-secondary"
        : "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]";

  const badgeLabel = isLiveMode
    ? isLoadingLive
      ? "CHECKING"
      : status === "LIVE"
        ? "PREPROD"
        : status
    : "DEMO";

  const badgeVariant = isLiveMode
    ? isLoadingLive
      ? "neutral"
      : status === "LIVE"
        ? "positive"
        : status === "STALE"
          ? "warning"
          : "critical"
    : "demo";

  const message = isLiveMode
    ? isLoadingLive
      ? "Checking server-side Cardano Preprod provider..."
      : isLiveReady
        ? "Read-only Cardano Preprod indexer active. Wallet signing & submission remain disabled."
        : "Preprod provider unavailable. Fail-closed: DEMO fixtures are never substituted in LIVE mode."
    : compact
      ? "Local DEMO fixture preview. Preprod/Mainnet wallet signing is disabled; isolated Yaci DevKit test wallets only."
      : "Local DEMO fixture preview. No live Cardano node, Preprod/Mainnet signing, or on-chain execution is active.";

  const adapterTag = isLiveMode
    ? isLoadingLive
      ? "ENV: PREPROD · PROBING"
      : isLiveReady
        ? "ENV: PREPROD · READ-ONLY"
        : "ENV: PREPROD · UNAVAILABLE"
    : "ENV: DEMO · PREPROD SIGNING DISABLED";

  return (
    <div
      role={isUnavailable ? "alert" : "status"}
      aria-label="Environment and data source status"
      className={`border-b ${bannerTone}`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2.5 text-xs leading-5">
          {isLiveMode && isLoadingLive ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : isUnavailable ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : isLiveReady ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <Badge variant={badgeVariant}>{badgeLabel}</Badge>
          <span className="font-medium">{message}</span>
        </div>
        <span className="font-mono text-[11px] opacity-85">{adapterTag}</span>
      </div>
    </div>
  );
}
