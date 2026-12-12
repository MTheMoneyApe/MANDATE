import { Info } from "lucide-react";
import { Badge } from "./badge";

export function DemoBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Demo data notice"
      className="border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2.5 text-xs leading-5">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <Badge variant="demo">DEMO DATA</Badge>
          <span className="font-medium">
            {compact
              ? "Offline interface preview. No live Cardano wallet or chain connectivity."
              : "Static M01 fixture preview. No live Cardano node, CIP-30 wallet signing, or on-chain execution is active."}
          </span>
        </div>
        <span className="font-mono text-[11px] opacity-85">
          ADAPTER: MOCK_M01_V1
        </span>
      </div>
    </div>
  );
}
