"use client";

import React, { useMemo, useState } from "react";
import { computeMandatoryMinOutAtoms } from "@/lib/domain/policy-math";
import { formatAtoms } from "@/lib/utils";

/**
 * Interactive verifier for the M01 ceiling formula:
 * mandatory_min_out_atoms = ceil(offered * num * 10^ask_dec * (10_000 - slippage_bps) / (den * 10^offer_dec * 10_000))
 * Default values match the canonical M01_VAULT_SPEC.md vector: 120 tADA * (163/250) * 0.99 = 77,457,600 atoms.
 */
export function SlippageCalculator() {
  const [offeredAda, setOfferedAda] = useState("120");
  const [numerator, setNumerator] = useState("163");
  const [denominator, setDenominator] = useState("250");
  const [slippageBps, setSlippageBps] = useState(100);
  const [askDecimals, setAskDecimals] = useState(6);

  const result = useMemo(() => {
    try {
      const offeredNum = Number(offeredAda);
      if (!Number.isFinite(offeredNum) || offeredNum <= 0) {
        return { error: "Offered amount must be a positive number." };
      }
      const offeredAtoms = BigInt(Math.round(offeredNum * 1_000_000));
      const minOut = computeMandatoryMinOutAtoms({
        offeredAtoms,
        oracleNumerator: BigInt(numerator),
        oracleDenominator: BigInt(denominator),
        offerDecimals: 6,
        askDecimals,
        slippageBps,
      });
      return {
        minOutAtoms: minOut.toString(),
        minOutHuman: formatAtoms(minOut, askDecimals, Math.min(askDecimals, 4)),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Invalid input" };
    }
  }, [offeredAda, numerator, denominator, slippageBps, askDecimals]);

  return (
    <div className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
          M01 Slippage Ceiling Verifier
        </h2>
        <p className="text-xs text-fg-muted">
          Exact arbitrary-precision BigInt ceiling calculation (never truncates
          intermediate thresholds). Preloaded with the M01 spec vector.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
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
          <span className="text-fg-muted">Oracle Num</span>
          <input
            type="number"
            min={1}
            value={numerator}
            onChange={(e) => setNumerator(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Oracle Den</span>
          <input
            type="number"
            min={1}
            value={denominator}
            onChange={(e) => setDenominator(e.target.value)}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Slippage (bps)</span>
          <input
            type="number"
            min={0}
            max={9999}
            value={slippageBps}
            onChange={(e) => setSlippageBps(Number(e.target.value))}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-fg-muted">Ask Decimals</span>
          <input
            type="number"
            min={0}
            max={18}
            value={askDecimals}
            onChange={(e) => setAskDecimals(Number(e.target.value))}
            className="w-full rounded-md border border-border-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-primary"
          />
        </label>
      </div>

      {"error" in result ? (
        <p className="text-xs text-[var(--status-critical)]">{result.error}</p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-subtle bg-subtle px-4 py-3 text-xs">
          <span className="text-fg-secondary">
            Mandatory Net Minimum Output (ceil)
          </span>
          <div className="font-mono text-right">
            <span className="font-semibold text-fg-primary">
              {result.minOutHuman} quote
            </span>
            <span className="ml-2 text-fg-muted">
              ({result.minOutAtoms} atoms)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
