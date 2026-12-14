import type { AssetHolding } from "@/lib/types/ui";
import { formatAtoms, formatUsd } from "@/lib/utils";

const SEGMENT_COLORS = [
  "bg-fg-primary",
  "bg-[var(--accent-brand)]",
  "bg-fg-muted",
  "bg-[var(--status-positive)]",
];

export function AllocationBar({ holdings }: { holdings: AssetHolding[] }) {
  const computed = holdings.map((holding, idx) => {
    const freeHuman =
      Number(BigInt(holding.vaultFreeAtoms)) / 10 ** holding.asset.decimals;
    const escrowHuman =
      Number(BigInt(holding.escrowCommittedAtoms)) /
      10 ** holding.asset.decimals;
    const freeUsd = freeHuman * holding.asset.demoUsdPrice;
    const escrowUsd = escrowHuman * holding.asset.demoUsdPrice;
    return {
      holding,
      freeUsd,
      escrowUsd,
      totalUsd: freeUsd + escrowUsd,
      colorClass: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
    };
  });

  const grandTotal = computed.reduce((acc, item) => acc + item.totalUsd, 0);

  return (
    <div className="space-y-4">
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-sm bg-subtle"
        role="img"
        aria-label="Asset allocation bar"
      >
        {computed.map((item) => {
          const pct = grandTotal > 0 ? (item.totalUsd / grandTotal) * 100 : 0;
          return (
            <div
              key={item.holding.asset.ticker}
              style={{ width: `${pct}%` }}
              className={item.colorClass}
              title={`${item.holding.asset.ticker}: ${pct.toFixed(1)}%`}
            />
          );
        })}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border-subtle text-[11px] uppercase tracking-[0.05em] text-fg-muted">
              <th className="py-2 pr-3 font-medium">Asset</th>
              <th className="py-2 px-3 font-medium text-right">
                Held in Vault (Free)
              </th>
              <th className="py-2 px-3 font-medium text-right">
                Committed (Pending Order)
              </th>
              <th className="py-2 pl-3 font-medium text-right">
                Weight / Ref. (Demo)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {computed.map((item) => {
              const pct =
                grandTotal > 0 ? (item.totalUsd / grandTotal) * 100 : 0;
              const hasEscrow = BigInt(item.holding.escrowCommittedAtoms) > 0n;
              return (
                <tr key={item.holding.asset.ticker} className="tabular-nums">
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-xs ${item.colorClass}`}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="font-medium text-fg-primary">
                          {item.holding.asset.ticker}
                        </div>
                        <div className="text-[11px] text-fg-muted">
                          {item.holding.asset.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="font-mono text-fg-primary">
                      {formatAtoms(
                        item.holding.vaultFreeAtoms,
                        item.holding.asset.decimals,
                        2
                      )}{" "}
                      {item.holding.asset.ticker}
                    </div>
                    <div className="text-[11px] text-fg-muted">
                      {formatUsd(item.freeUsd)}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {hasEscrow ? (
                      <>
                        <div className="font-mono font-medium text-[var(--status-warning)]">
                          {formatAtoms(
                            item.holding.escrowCommittedAtoms,
                            item.holding.asset.decimals,
                            2
                          )}{" "}
                          {item.holding.asset.ticker}
                        </div>
                        <div className="text-[11px] text-[var(--status-warning)]">
                          {formatUsd(item.escrowUsd)} in escrow
                        </div>
                      </>
                    ) : (
                      <span className="font-mono text-fg-muted">0.00</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono">
                    <span className="text-fg-primary">{pct.toFixed(1)}%</span>
                    <span className="text-fg-muted">
                      {" "}
                      / {item.holding.targetWeightPct}%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-fg-muted">
        Ref. percentages are illustrative demo benchmarks only. Off-chain Quant
        Engine proposals optimize spot allocation by risk, expected return, and
        costs; on-chain VaultPolicy enforces slippage, max trade size, daily
        spend budget, batcher fee bounds, and oracle freshness.
      </p>
    </div>
  );
}
