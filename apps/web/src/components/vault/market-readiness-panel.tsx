"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, Lock, ShieldAlert } from "lucide-react";
import type { MarketReadinessSnapshot, MarketState } from "@/lib/types/m01";
import type {
  LiveNetworkSnapshot,
  LiveVaultDiscoveryResult,
} from "@/lib/adapters/live-adapter";
import { isPreprodSigningFlagEnabled } from "@/lib/domain/tx-gate";
import { Badge } from "@/components/ui/badge";

export const DEFAULT_PREPROD_MARKET_READINESS: MarketReadinessSnapshot = {
  network: "preprod",
  dexProtocol: "Minswap V2 (Preprod Discovery)",
  pair: "tADA / tUSDM",
  state: "BLOCKED",
  provenance: "SYNTHETIC_FIXTURE",
  executionAuthorized: false,
  abiVersion: 4,
  oracleSource: "MANDATE_ORACLE_V1 (FeedDatum)",
  reasons: [
    "No live Preprod discovery report loaded; fail-closed BLOCKED.",
    "Simulated swaps execute exclusively in CPMM Simulator / Yaci DevKit, never on a live external DEX.",
  ],
};

/**
 * Derives a live `MarketReadinessSnapshot` from `/api/cardano/network` and `/api/cardano/vaults`.
 * Fail-closed: returns `SYNTHETIC_FIXTURE` / `BLOCKED` whenever live Preprod verification is absent.
 */
export function deriveLiveMarketReadiness(
  network: LiveNetworkSnapshot | null,
  vaults: LiveVaultDiscoveryResult | null,
  preprodSigningEnabled = isPreprodSigningFlagEnabled()
): MarketReadinessSnapshot {
  if (!network || network.status !== "LIVE" || network.network !== "preprod") {
    return DEFAULT_PREPROD_MARKET_READINESS;
  }

  const reasons: string[] = [
    network.slot !== undefined
      ? `Preprod tip verified via ${network.provider} (slot ${network.slot}).`
      : `Preprod network verified via ${network.provider}.`,
  ];

  let state: MarketState = "BLOCKED";
  let pair = DEFAULT_PREPROD_MARKET_READINESS.pair;

  if (vaults && vaults.status === "LIVE" && vaults.deploymentVerified) {
    if (vaults.vaults.length > 0) {
      state = "VERIFIED";
      const first = vaults.vaults[0];
      pair = `${first.offerAsset.ticker} / ${first.askAsset.ticker}`;
      reasons.push(
        `Discovered ${vaults.vaults.length} live ABI v4 Preprod vault(s) (${vaults.rejectedCount} rejected).`
      );
    } else {
      state = "DISCOVERED";
      reasons.push(
        "Preprod ABI v4 deployment verified, but 0 active vault UTxOs discovered at script address."
      );
    }
  } else {
    state = "BLOCKED";
    reasons.push(
      vaults?.reason ??
        "Preprod vault deployment manifest unavailable; execution remains fail-closed BLOCKED."
    );
  }

  const executionAuthorized = state === "VERIFIED" && preprodSigningEnabled === true;
  if (!executionAuthorized) {
    reasons.push(
      preprodSigningEnabled
        ? "Execution remains blocked until at least one live ABI v4 Preprod vault is verified."
        : "Preprod signing feature flag (MANDATE_ENABLE_PREPROD_PREPARE) is disabled."
    );
  }

  return {
    network: "preprod",
    dexProtocol: "Minswap V2 (Preprod Discovery)",
    pair,
    state,
    provenance: "REAL_PREPROD_DISCOVERY",
    executionAuthorized,
    abiVersion: 4,
    oracleSource: "MANDATE_ORACLE_V1 (FeedDatum)",
    reasons,
  };
}

function stateBadgeVariant(
  state: MarketState
): "positive" | "warning" | "critical" | "neutral" {
  switch (state) {
    case "VERIFIED":
      return "positive";
    case "DISCOVERED":
      return "warning";
    case "UNSUPPORTED":
    case "BLOCKED":
      return "critical";
  }
}

export function MarketReadinessPanel({
  snapshot: snapshotProp,
  enableLiveProbe = true,
}: {
  snapshot?: MarketReadinessSnapshot;
  enableLiveProbe?: boolean;
}) {
  const [liveSnapshot, setLiveSnapshot] = useState<MarketReadinessSnapshot | null>(null);

  useEffect(() => {
    if (snapshotProp !== undefined || !enableLiveProbe) return;
    if (typeof globalThis.fetch !== "function") return;

    let cancelled = false;
    (async () => {
      try {
        const [netRes, vaultsRes] = await Promise.all([
          globalThis.fetch("/api/cardano/network", { cache: "no-store" }),
          globalThis.fetch("/api/cardano/vaults", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        const net = netRes.ok
          ? ((await netRes.json()) as LiveNetworkSnapshot)
          : null;
        const vaults = vaultsRes.ok
          ? ((await vaultsRes.json()) as LiveVaultDiscoveryResult)
          : null;
        if (cancelled) return;
        if (net && net.status === "LIVE" && net.network === "preprod") {
          setLiveSnapshot(deriveLiveMarketReadiness(net, vaults));
        }
      } catch {
        // Fail-closed: preserve default SSR/test readiness snapshot on network failure.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [snapshotProp, enableLiveProbe]);

  const snapshot = snapshotProp ?? liveSnapshot ?? DEFAULT_PREPROD_MARKET_READINESS;

  return (
    <section
      aria-labelledby="market-readiness-heading"
      className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Database className="h-4 w-4 text-fg-muted" aria-hidden="true" />
            <h2
              id="market-readiness-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Market Integration Readiness · ABI v{snapshot.abiVersion}
            </h2>
            <Badge variant={stateBadgeVariant(snapshot.state)}>
              {snapshot.state}
            </Badge>
            <Badge
              variant={
                snapshot.provenance === "REAL_PREPROD_DISCOVERY"
                  ? "positive"
                  : "demo"
              }
            >
              {snapshot.provenance}
            </Badge>
          </div>
          <p className="text-xs text-fg-muted">
            {snapshot.dexProtocol} · {snapshot.pair} · Fail-closed readiness
            aligned with M11-G.4 / M11-G.5.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={snapshot.executionAuthorized ? "positive" : "critical"}>
            Execution Authorized: {snapshot.executionAuthorized ? "True" : "False"}
          </Badge>
          <Badge variant="warning">CPMM Simulator / Yaci DevKit</Badge>
          <Badge variant="critical">MAINNET DISABLED</Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-md border border-border-subtle bg-bg-subtle/40 p-3 space-y-1">
          <div className="text-fg-muted font-medium">ABI v4 On-Chain Support</div>
          <div className="flex items-center gap-1.5 text-fg-primary">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-positive)] shrink-0" aria-hidden="true" />
            <span>Bounded batcher fee &amp; Settings cap</span>
          </div>
          <div className="flex items-center gap-1.5 text-fg-primary">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-positive)] shrink-0" aria-hidden="true" />
            <span>MinswapV2Adapter (Settle / Cancel)</span>
          </div>
          <div className="flex items-center gap-1.5 text-fg-primary">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-positive)] shrink-0" aria-hidden="true" />
            <span>MANDATE_ORACLE_V1 FeedDatum</span>
          </div>
        </div>

        <div className="rounded-md border border-border-subtle bg-bg-subtle/40 p-3 space-y-1">
          <div className="text-fg-muted font-medium">Provenance &amp; Custody</div>
          <div className="flex items-center gap-1.5 text-fg-primary">
            <Lock className="h-3.5 w-3.5 text-fg-muted shrink-0" aria-hidden="true" />
            <span>Discovery ≠ Execution Authorization</span>
          </div>
          <p className="text-fg-muted leading-relaxed">
            Simulated execution uses{" "}
            <strong className="text-fg-primary">CPMM Simulator / Yaci DevKit</strong>{" "}
            only, never a live external DEX.
          </p>
        </div>

        <div className="rounded-md border border-border-subtle bg-bg-subtle/40 p-3 space-y-1">
          <div className="text-fg-muted font-medium">Readiness Gate Reasons</div>
          <ul className="space-y-1 text-fg-muted">
            {snapshot.reasons.map((reason) => (
              <li key={reason} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {!snapshot.executionAuthorized && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3 text-xs text-[var(--status-critical)]"
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Live Preprod execution remains blocked (<code>Execution Authorized: False</code>)
            until a real Preprod discovery report with verified pool reserves and
            fresh authenticated oracle evidence is loaded.
          </span>
        </div>
      )}
    </section>
  );
}
