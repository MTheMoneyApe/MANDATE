"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronUp, Compass, Lock } from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DemoLifecycleStep {
  step: number;
  id:
    | "create-vault"
    | "deposit"
    | "policy"
    | "agent"
    | "proposal"
    | "rebalance"
    | "revoke"
    | "recovery";
  label: string;
  href: string;
  summary: string;
}

export const DEMO_LIFECYCLE_STEPS: readonly DemoLifecycleStep[] = [
  {
    step: 1,
    id: "create-vault",
    label: "Create Vault",
    href: "/app/vaults/new",
    summary: "Initialize owner-custodied Vault NFT & datum",
  },
  {
    step: 2,
    id: "deposit",
    label: "Deposit",
    href: "/app/vaults/vault-ada-iag-02",
    summary: "Fund vault UTxO with ADA or native assets",
  },
  {
    step: 3,
    id: "policy",
    label: "Policy",
    href: "/app/vaults/vault-ada-usdm-01/policies",
    summary: "Set drift, slippage, max-trade, and cooldown bounds",
  },
  {
    step: 4,
    id: "agent",
    label: "Agent",
    href: "/app/vaults/vault-ada-usdm-01/policies",
    summary: "Register bounded delegate key (no withdrawal rights)",
  },
  {
    step: 5,
    id: "proposal",
    label: "Proposal",
    href: "/app/strategy",
    summary: "Inspect advisory Quant rebalance proposal",
  },
  {
    step: 6,
    id: "rebalance",
    label: "Rebalance",
    href: "/app/strategy",
    summary: "Simulate bounded swap via SIMULATED DEX CPMM",
  },
  {
    step: 7,
    id: "revoke",
    label: "Revoke",
    href: "/app/vaults/vault-ada-usdm-01/policies",
    summary: "Owner revokes agent key or cancels proposal",
  },
  {
    step: 8,
    id: "recovery",
    label: "Recovery",
    href: "/app/activity",
    summary: "Owner full-custody withdrawal & audit trail",
  },
] as const;

export interface ExecutionEnvironmentMode {
  code: "DEMO" | "YACI" | "PREPROD" | "UNAVAILABLE";
  variant: BadgeVariant;
  label: string;
  description: string;
}

export const EXECUTION_ENVIRONMENT_MODES: readonly ExecutionEnvironmentMode[] =
  [
    {
      code: "DEMO",
      variant: "demo",
      label: "DEMO",
      description:
        "Fixture-backed guided walkthrough. No real funds, no on-chain signing.",
    },
    {
      code: "YACI",
      variant: "info",
      label: "YACI",
      description:
        "Isolated local Yaci DevKit test-wallet tx prep only when devnet + CIP-57 blueprint are verified.",
    },
    {
      code: "PREPROD",
      variant: "warning",
      label: "PREPROD",
      description:
        "Read-only CIP-30 wallet inspection & Preprod queries. Signing and submission disabled (canSign=false, canSubmit=false).",
    },
    {
      code: "UNAVAILABLE",
      variant: "critical",
      label: "UNAVAILABLE",
      description:
        "Fail-closed state when blueprint, provider, or Quant backend is unreachable. No silent mock fallback.",
    },
  ] as const;

function resolveActiveStepId(pathname: string): DemoLifecycleStep["id"] {
  if (pathname === "/app/vaults/new") return "create-vault";
  if (pathname.endsWith("/policies")) return "policy";
  if (pathname.startsWith("/app/vaults/")) return "deposit";
  if (pathname.startsWith("/app/strategy")) return "proposal";
  if (pathname.startsWith("/app/activity")) return "recovery";
  return "create-vault";
}

export function DemoTourBar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "/app";
  const [selectedStepId, setSelectedStepId] = useState<
    DemoLifecycleStep["id"] | null
  >(null);
  const [showModes, setShowModes] = useState(true);

  const activeStepId = selectedStepId ?? resolveActiveStepId(pathname);
  const activeStep =
    DEMO_LIFECYCLE_STEPS.find((s) => s.id === activeStepId) ??
    DEMO_LIFECYCLE_STEPS[0];

  return (
    <section
      aria-label="Guided 8-step vault lifecycle tour"
      className="border-b border-border-subtle bg-surface/80 px-4 py-3 text-xs sm:px-6"
    >
      <div className="mx-auto max-w-6xl space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
            <span className="font-semibold text-fg-primary">
              8-Step Vault Lifecycle Guide
            </span>
            <span className="hidden text-fg-muted sm:inline">
              — Step {activeStep.step}/8: {activeStep.label} (
              {activeStep.summary})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--status-warning)]">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Preprod/Mainnet signTx=OFF
            </span>
            <button
              type="button"
              onClick={() => setShowModes((prev) => !prev)}
              aria-expanded={showModes}
              className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-0.5 font-mono text-[11px] text-fg-secondary hover:bg-subtle hover:text-fg-primary cursor-pointer"
            >
              Modes
              {showModes ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <ol aria-label="Vault lifecycle steps" className="grid gap-1.5">
          {DEMO_LIFECYCLE_STEPS.map((item) => {
            const isActive = item.id === activeStepId;
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={() => {
                    setSelectedStepId(item.id);
                    onNavigate?.();
                  }}
                  aria-current={isActive ? "step" : undefined}
                  title={item.summary}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "border-accent bg-accent text-accent-fg"
                      : "border-border-subtle bg-canvas text-fg-secondary hover:bg-subtle hover:text-fg-primary",
                  )}
                >
                  <span className="font-mono text-[10px] opacity-80">
                    {item.step}.
                  </span>
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ol>

        {showModes && (
          <div
            aria-label="Execution environment modes"
            className="grid gap-2 border-t border-border-subtle pt-2.5 grid-cols-1"
          >
            {EXECUTION_ENVIRONMENT_MODES.map((env) => (
              <div
                key={env.code}
                className="flex items-start gap-2 rounded border border-border-subtle bg-canvas px-2.5 py-1.5"
              >
                <Badge
                  variant={env.variant}
                  className="mt-0.5 shrink-0 font-mono"
                >
                  {env.label}
                </Badge>
                <p className="text-[11px] leading-snug text-fg-muted">
                  {env.description}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
