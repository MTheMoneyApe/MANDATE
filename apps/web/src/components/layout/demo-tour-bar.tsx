"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DemoTourStep {
  step: number;
  timeRange: string;
  href: string;
  shortLabel: string;
  title: string;
  securityNote: string;
  evidenceBadge: "DEMO" | "YACI" | "PREPROD" | "UNAVAILABLE";
  match: (pathname: string) => boolean;
}

export const DEMO_TOUR_STEPS: DemoTourStep[] = [
  {
    step: 1,
    timeRange: "0:00–0:25",
    href: "/",
    shortLabel: "Landing",
    title: "Protocol Thesis & Non-Custodial Guarantees",
    securityNote:
      "Owner custody is immutable on-chain. Agents can only propose bounded rebalances; signing on Preprod/Mainnet is intentionally disabled.",
    evidenceBadge: "DEMO",
    match: (p) => p === "/",
  },
  {
    step: 2,
    timeRange: "0:25–0:55",
    href: "/app",
    shortLabel: "Overview",
    title: "Portfolio Overview & Honest Data Modes",
    securityNote:
      "Switch between DEMO fixtures and LIVE Preprod checks. If Preprod is unconfigured, MANDATE fails closed as UNAVAILABLE with zero silent mock fallback.",
    evidenceBadge: "PREPROD",
    match: (p) => p === "/app",
  },
  {
    step: 3,
    timeRange: "0:55–1:20",
    href: "/app/vaults/new",
    shortLabel: "Create Vault",
    title: "Vault Creation & ABI v3 Policy Bounds",
    securityNote:
      "Define immutable payout address, daily notional caps, slippage ceilings, and oracle freshness windows before any capital is delegated.",
    evidenceBadge: "YACI",
    match: (p) => p === "/app/vaults/new",
  },
  {
    step: 4,
    timeRange: "1:20–1:55",
    href: "/app/vaults/vault-ada-iag-02",
    shortLabel: "Vault & Escrow",
    title: "Free Capital vs. Committed Escrow & Emergency Controls",
    securityNote:
      "Free vault capital stays under owner control. Revoking an agent blocks new trades immediately, while in-flight escrow settles or cancels independently.",
    evidenceBadge: "YACI",
    match: (p) =>
      p.startsWith("/app/vaults/") &&
      p !== "/app/vaults/new" &&
      !p.endsWith("/policies"),
  },
  {
    step: 5,
    timeRange: "1:55–2:15",
    href: "/app/vaults/vault-ada-usdm-01/policies",
    shortLabel: "Policies",
    title: "On-Chain Policy Editor & Agent Delegation",
    securityNote:
      "Policy updates require owner signature and increment policy_version on-chain, invalidating stale agent intents automatically.",
    evidenceBadge: "PREPROD",
    match: (p) => p.endsWith("/policies"),
  },
  {
    step: 6,
    timeRange: "2:15–2:40",
    href: "/app/strategy",
    shortLabel: "Strategy",
    title: "Advisory-Only Quant Engine & Simulated DEX",
    securityNote:
      "Quant proposals are strictly advisory and fail closed as UNAVAILABLE when offline. Swaps use a local simulated CPMM escrow (Minswap V2 deferred).",
    evidenceBadge: "UNAVAILABLE",
    match: (p) => p.startsWith("/app/strategy"),
  },
  {
    step: 7,
    timeRange: "2:40–3:00",
    href: "/app/activity",
    shortLabel: "Activity",
    title: "Verifiable Audit Trail & Policy Rejections",
    securityNote:
      "Every confirmed, pending, and policy-rejected action is logged with nonce progression, policy version, and invariant notes.",
    evidenceBadge: "DEMO",
    match: (p) => p.startsWith("/app/activity"),
  },
];

function badgeVariantFor(
  evidence: DemoTourStep["evidenceBadge"]
): "demo" | "warning" | "neutral" | "critical" {
  switch (evidence) {
    case "DEMO":
      return "demo";
    case "YACI":
      return "warning";
    case "PREPROD":
      return "neutral";
    case "UNAVAILABLE":
      return "critical";
  }
}

export function DemoTourBar() {
  const pathname = usePathname() ?? "/";
  const [expanded, setExpanded] = useState(false);

  const currentIndex = Math.max(
    0,
    DEMO_TOUR_STEPS.findIndex((s) => s.match(pathname))
  );
  const current = DEMO_TOUR_STEPS[currentIndex];
  const prevStep = currentIndex > 0 ? DEMO_TOUR_STEPS[currentIndex - 1] : null;
  const nextStep =
    currentIndex < DEMO_TOUR_STEPS.length - 1
      ? DEMO_TOUR_STEPS[currentIndex + 1]
      : null;

  return (
    <aside
      aria-label="3-Minute Demo Guide"
      className="border-b border-border-subtle bg-subtle/60 text-xs"
    >
      <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Compass
              className="h-3.5 w-3.5 shrink-0 text-fg-muted"
              aria-hidden="true"
            />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-fg-primary">
              3-Min Demo
            </span>
            <span className="font-mono text-[11px] text-fg-muted">
              {current.step}/7 · {current.timeRange}
            </span>
            <Badge
              variant={badgeVariantFor(current.evidenceBadge)}
              className="font-mono text-[10px]"
            >
              {current.evidenceBadge}
            </Badge>
            <span className="hidden truncate font-medium text-fg-secondary md:inline">
              {current.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {prevStep ? (
              <Link
                href={prevStep.href}
                className="inline-flex h-6 items-center gap-1 rounded border border-border-subtle bg-surface px-2 font-mono text-[11px] text-fg-secondary transition-colors hover:bg-subtle hover:text-fg-primary"
                aria-label={`Previous step: ${prevStep.shortLabel}`}
              >
                <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                Prev
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="inline-flex h-6 items-center gap-1 rounded border border-border-subtle bg-surface/40 px-2 font-mono text-[11px] text-fg-muted opacity-50"
              >
                <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                Prev
              </span>
            )}

            {nextStep ? (
              <Link
                href={nextStep.href}
                className="inline-flex h-6 items-center gap-1 rounded border border-border-strong bg-accent px-2 font-mono text-[11px] font-medium text-accent-fg transition-opacity hover:opacity-90"
                aria-label={`Next step: ${nextStep.shortLabel}`}
              >
                Next
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                href="/"
                className="inline-flex h-6 items-center gap-1 rounded border border-border-subtle bg-surface px-2 font-mono text-[11px] text-fg-secondary transition-colors hover:bg-subtle hover:text-fg-primary"
                aria-label="Restart demo tour"
              >
                Restart
              </Link>
            )}

            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="demo-tour-details"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex h-6 items-center gap-1 rounded border border-border-subtle bg-surface px-2 font-mono text-[11px] text-fg-secondary transition-colors hover:bg-subtle hover:text-fg-primary cursor-pointer"
            >
              {expanded ? "Hide Notes" : "Guide Notes"}
              {expanded ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {expanded && (
          <div
            id="demo-tour-details"
            className="mt-2.5 space-y-2.5 border-t border-border-subtle pt-2.5"
          >
            <div className="flex items-start gap-2 text-fg-secondary">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-muted"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                <strong className="text-fg-primary">{current.title}:</strong>{" "}
                {current.securityNote}
              </p>
            </div>

            <nav
              aria-label="Demo tour steps"
              className="flex flex-wrap items-center gap-1.5"
            >
              {DEMO_TOUR_STEPS.map((s) => {
                const isCurrent = s.step === current.step;
                return (
                  <Link
                    key={s.step}
                    href={s.href}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn(
                      "inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors",
                      isCurrent
                        ? "border-accent bg-accent text-accent-fg"
                        : "border-border-subtle bg-surface text-fg-muted hover:text-fg-primary"
                    )}
                  >
                    <span>{s.step}.</span>
                    <span>{s.shortLabel}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </div>
    </aside>
  );
}
