import { ArrowDown, ArrowRight, KeyRound, Lock, ShieldCheck, Cpu, Layers } from "lucide-react";

const NODES = [
  {
    id: "user",
    step: "01",
    role: "User",
    subtitle: "Owner Key · Non-Custodial",
    detail:
      "Creates the vault, sets immutable payout destination, configures financial policies, and retains instant revoke and emergency withdrawal rights.",
    icon: KeyRound,
    boundary: "Full Sovereignty",
  },
  {
    id: "policies",
    step: "02",
    role: "Financial Policies",
    subtitle: "Inline VaultDatum Rules",
    detail:
      "Slippage cap (bps), daily lovelace budget, trade count allowance, oracle freshness window, and directed spot pair stored directly on-chain.",
    icon: ShieldCheck,
    boundary: "Deterministic Bounds",
  },
  {
    id: "quant",
    step: "03",
    role: "Quant Engine",
    subtitle: "Zero Private Keys · Propose Only",
    detail:
      "Evaluates verified oracle history (>= 30 observations) and optimizes spot allocation by risk, expected return, and costs. Produces a typed RebalanceIntent or returns HOLD.",
    icon: Cpu,
    boundary: "No Custody",
  },
  {
    id: "vault",
    step: "04",
    role: "Smart Vault",
    subtitle: "Thread NFT · Single Pending Escrow",
    detail:
      "Holds user capital in an authenticated eUTxO. Separates free vault capital from funds committed to an active spot rebalance order.",
    icon: Lock,
    boundary: "Capital Conservation",
  },
  {
    id: "cardano",
    step: "05",
    role: "Cardano",
    subtitle: "Plutus V3 · Deterministic Enforcement",
    detail:
      "Validates every state transition atomically: nonce continuity, minimum net output ceiling, oracle sequence, and immutable payout integrity.",
    icon: Layers,
    boundary: "On-Chain Verification",
  },
];

export function ArchitectureFlow() {
  return (
    <div className="space-y-6">
      {/* Structured relationship matrix */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle md:grid-cols-5">
        {NODES.map((node, index) => {
          const Icon = node.icon;
          return (
            <div
              key={node.id}
              className="flex flex-col justify-between bg-surface p-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-fg-muted">
                    {node.step}
                  </span>
                  <Icon
                    className="h-4 w-4 text-fg-secondary"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
                    {node.role}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
                    {node.subtitle}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-fg-secondary">
                  {node.detail}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-border-subtle pt-3">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-fg-muted">
                  {node.boundary}
                </span>
                {index < NODES.length - 1 && (
                  <>
                    <ArrowRight
                      className="hidden h-3.5 w-3.5 text-fg-muted md:block"
                      aria-hidden="true"
                    />
                    <ArrowDown
                      className="h-3.5 w-3.5 text-fg-muted md:hidden"
                      aria-hidden="true"
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Explicit trust boundary bar */}
      <div className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-5 text-xs sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-fg-muted">
            Proposal Layer
          </span>
          <span className="font-medium text-fg-primary">
            AI proposes. Zero custody or withdrawal authority.
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-fg-muted">
            Verification Layer
          </span>
          <span className="font-medium text-fg-primary">
            Cardano enforces every limit, slippage bound, and oracle check.
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-fg-muted">
            Control Layer
          </span>
          <span className="font-medium text-fg-primary">
            You remain in control: revoke agent or withdraw free capital anytime.
          </span>
        </div>
      </div>
    </div>
  );
}
