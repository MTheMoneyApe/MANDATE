"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft } from "lucide-react";
import {
  M03_DEX_STATUS,
  quoteSimulatedSwap,
} from "@/lib/domain/simulated-dex";
import { formatAtoms } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

/**
 * Interactive M03-A CPMM Quote & Settlement Panel (`off-chain/src/vault/simulated-dex.ts`).
 * Explicitly labeled `SIMULATED DEX` — Minswap V2 remains `NO-GO`.
 */
export function SimulatedDexPanel() {
  const [reserveInAda, setReserveInAda] = useState("10000");
  const [reserveOutUsdm, setReserveOutUsdm] = useState("6520");
  const [offeredAda, setOfferedAda] = useState("120");
  const [minOutUsdm, setMinOutUsdm] = useState("77.0");
  const [feeBps, setFeeBps] = useState(Number(M03_DEX_STATUS.defaultFeeBps));

  const quote = useMemo(() => {
    const rIn = Number(reserveInAda);
    const rOut = Number(reserveOutUsdm);
    const off = Number(offeredAda);
    const minOut = Number(minOutUsdm);
    if (
      !Number.isFinite(rIn) ||
      !Number.isFinite(rOut) ||
      !Number.isFinite(off) ||
      !Number.isFinite(minOut) ||
      rIn <= 0 ||
      rOut <= 0 ||
      off <= 0 ||
      minOut <= 0
    ) {
      return {
        ok: false as const,
        adapter: "SIMULATED DEX" as const,
        minswapV2Status: "NO-GO" as const,
        error: "All reserves, offered amount, and minimum output must be positive.",
        meetsMinimum: false as const,
      };
    }

    return quoteSimulatedSwap({
      reserveIn: BigInt(Math.round(rIn * 1_000_000)),
      reserveOut: BigInt(Math.round(rOut * 1_000_000)),
      offered: BigInt(Math.round(off * 1_000_000)),
      minimum: BigInt(Math.round(minOut * 1_000_000)),
      feeBps: BigInt(Math.trunc(feeBps)),
    });
  }, [reserveInAda, reserveOutUsdm, offeredAda, minOutUsdm, feeBps]);

  return (
    <section
      aria-labelledby="simulated-dex-heading"
      className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ArrowRightLeft
              className="h-4 w-4 text-fg-muted"
              aria-hidden="true"
            />
            <h2
              id="simulated-dex-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              M03-A CPMM Quote &amp; Settlement Simulator
            </h2>
            <Badge variant="warning">SIMULATED DEX</Badge>
            <Badge variant="critical">MINSWAP V2: NO-GO</Badge>
          </div>
          <p className="text-xs text-fg-muted">
            Exact BigInt constant-product formula from{" "}
            <code className="font-mono">off-chain/src/vault/simulated-dex.ts</code>{" "}
            (<code>VaultLifecycleBuilders.settleSimulated</code>). Fee is kept in
            reserve; default 30 bps in Yaci DevKit tests.
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning)]">
        <AlertTriangle
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        />
        <span>{M03_DEX_STATUS.disclaimer}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Reserve In (ADA)</span>
          <input
            type="number"
            min={1}
            value={reserveInAda}
            onChange={(e) => setReserveInAda(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Reserve Out (USDM)</span>
          <input
            type="number"
            min={1}
            value={reserveOutUsdm}
            onChange={(e) => setReserveOutUsdm(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Offered (ADA)</span>
          <input
            type="number"
            min={1}
            value={offeredAda}
            onChange={(e) => setOfferedAda(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Min Out (USDM)</span>
          <input
            type="number"
            min={0.000001}
            step="0.1"
            value={minOutUsdm}
            onChange={(e) => setMinOutUsdm(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">CPMM Fee (bps)</span>
          <input
            type="number"
            min={0}
            max={9999}
            value={feeBps}
            onChange={(e) => setFeeBps(Number(e.target.value))}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
      </div>

      {quote.ok ? (
        <dl className="grid grid-cols-1 gap-3 rounded-md border border-border-subtle bg-subtle p-4 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-fg-muted">Simulated Settlement Output</dt>
            <dd className="mt-0.5 font-mono font-semibold text-fg-primary">
              {formatAtoms(quote.received, 6, 4)} USDM{" "}
              <span className="font-normal text-fg-muted">
                ({quote.received.toString()} atoms)
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Post-Swap Reserves (In / Out)</dt>
            <dd className="mt-0.5 font-mono text-fg-primary">
              {formatAtoms(quote.nextIn, 6, 2)} ADA /{" "}
              {formatAtoms(quote.nextOut, 6, 2)} USDM
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">M02-D Min-Out Check</dt>
            <dd className="mt-0.5">
              <Badge variant="positive">PASSES MIN_OUT (SIMULATED DEX)</Badge>
            </dd>
          </div>
        </dl>
      ) : (
        <div className="rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3 text-xs text-[var(--status-critical)]">
          <strong>SIMULATED DEX REJECTED:</strong> {quote.error}
        </div>
      )}
    </section>
  );
}
