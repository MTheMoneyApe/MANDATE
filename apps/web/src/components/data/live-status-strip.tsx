"use client";

import React from "react";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { useDataSource } from "./data-source-provider";
import { useWallet } from "@/components/wallet/wallet-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatAda, shortHash } from "@/lib/utils";

/**
 * Displays live Preprod adapter state and connected CIP-30 wallet summary.
 * When `mode === "LIVE"` and live data is UNAVAILABLE (e.g. VAULT_DEPLOYMENT_UNAVAILABLE),
 * gates out DEMO fixtures completely so mock data is never shown in LIVE mode.
 */
export function LiveStatusStrip({ children }: { children?: React.ReactNode }) {
  const {
    mode,
    status,
    liveNetwork,
    liveVaults,
    isLoadingLive,
    liveError,
    refreshLive,
    setMode,
  } = useDataSource();
  const { snapshot } = useWallet();

  const showLivePanel = mode === "LIVE";
  const showWalletPanel = snapshot.connectionMode === "cip30";
  const blockDemoContent = mode === "LIVE" && status !== "LIVE";

  return (
    <>
      {(showLivePanel || showWalletPanel) && (
        <div className="space-y-3 mb-6">
          {showWalletPanel && (
            <div className="rounded-lg border border-border-subtle bg-surface px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Wallet className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                <span className="font-medium text-fg-primary">
                  {snapshot.walletName}
                </span>
                <Badge
                  variant={
                    snapshot.networkStatus === "PREPROD_VERIFIED"
                      ? "positive"
                      : snapshot.networkStatus === "MAINNET_BLOCKED"
                        ? "critical"
                        : "warning"
                  }
                >
                  {snapshot.networkStatus}
                </Badge>
                <span className="font-mono text-fg-secondary">
                  {formatAda(snapshot.lovelace, 2)} · {snapshot.assets.length}{" "}
                  native assets · {snapshot.utxos.length} UTxOs
                </span>
              </div>

              <div className="flex items-center gap-2 font-mono text-[11px] text-fg-muted">
                {snapshot.networkStatus !== "PREPROD_VERIFIED" && (
                  <AlertTriangle
                    className="h-3.5 w-3.5 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {snapshot.changeAddressHex
                    ? shortHash(snapshot.changeAddressHex, 10, 6)
                    : "No address"}
                </span>
              </div>
            </div>
          )}

          {showLivePanel && isLoadingLive && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-border-subtle bg-surface p-5 text-xs space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Loader2
                    className="h-4 w-4 animate-spin text-fg-muted shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-fg-primary">
                    Checking Cardano Preprod Provider
                  </span>
                  <Badge variant="neutral">PREPROD · CHECKING</Badge>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setMode("DEMO")}
                >
                  Switch to DEMO Fixtures
                </Button>
              </div>
              <p className="text-fg-secondary">
                Probing server-side Cardano Preprod indexer and vault deployment
                manifest. DEMO fixtures remain hidden until live verification
                completes.
              </p>
            </div>
          )}

          {showLivePanel && !isLoadingLive && (
            <div
              role={
                status === "UNAVAILABLE" || liveError ? "alert" : "status"
              }
              className={`rounded-lg border bg-surface p-5 text-xs space-y-3 ${
                status === "LIVE"
                  ? "border-[var(--status-positive-border)]"
                  : "border-[var(--status-critical-border)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldAlert
                    className={`h-4 w-4 shrink-0 ${
                      status === "LIVE"
                        ? "text-[var(--status-positive)]"
                        : "text-[var(--status-critical)]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-fg-primary">
                    LIVE Preprod Data Mode
                  </span>
                  <Badge
                    variant={
                      status === "LIVE"
                        ? "positive"
                        : status === "STALE"
                          ? "warning"
                          : "critical"
                    }
                  >
                    {status === "LIVE"
                      ? "PREPROD"
                      : liveVaults?.code ?? status}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isLoadingLive}
                    onClick={() => void refreshLive()}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isLoadingLive ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    Re-check Preprod
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setMode("DEMO")}
                  >
                    Switch to DEMO Fixtures
                  </Button>
                </div>
              </div>

              {liveError ? (
                <p className="text-[var(--status-critical)] leading-relaxed">
                  Network probe error: {liveError}
                </p>
              ) : (
                <p className="text-fg-secondary leading-relaxed">
                  {liveVaults?.reason ??
                    liveNetwork?.reason ??
                    "Preprod vault deployment is not available. Switch to DEMO fixtures or connect a local Yaci DevKit instance."}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 font-mono text-[11px] text-fg-muted">
                <span>
                  Provider: {liveNetwork?.provider ?? "unconfigured"} · Network:{" "}
                  {liveNetwork?.network ?? "preprod"} · Wallet:{" "}
                  {snapshot.connectionMode === "cip30"
                    ? snapshot.walletName
                    : "disconnected (read-only)"}
                </span>
                <span>Silent mock fallback: DISABLED</span>
              </div>
            </div>
          )}
        </div>
      )}

      {!blockDemoContent && children}
    </>
  );
}
