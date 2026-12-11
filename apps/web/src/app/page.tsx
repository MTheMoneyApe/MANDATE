import Link from "next/link";
import { ArrowRight, ArrowUpRight, Lock, ShieldCheck, Ban, Layers } from "lucide-react";
import { MarketingHeader } from "@/components/layout/marketing-header";
import { DemoTourBar } from "@/components/layout/demo-tour-bar";
import { ArchitectureFlow } from "@/components/landing/architecture-flow";
import { BrandMark } from "@/components/layout/brand-mark";
import { Badge } from "@/components/ui/badge";

const GUARANTEES = [
  {
    icon: Lock,
    title: "Immutable custody & payout",
    body: "Owner credential and withdrawal destination are fixed at vault creation. Neither the quant engine, agent, nor keeper can redirect funds.",
  },
  {
    icon: ShieldCheck,
    title: "On-chain financial policies",
    body: "Slippage ceiling, per-order cap, daily lovelace budget, trade count, and oracle freshness are verified deterministically by Plutus V3.",
  },
  {
    icon: Ban,
    title: "Instant agent revocation",
    body: "Revoke autonomous execution in a single owner-signed transaction. Free vault capital remains immediately accessible via emergency withdrawal.",
  },
  {
    icon: Layers,
    title: "Strict capital segregation",
    body: "A single pending escrow order per vault is tracked by a dedicated order marker, cleanly separating free vault balances from committed swaps.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg-primary">
      <MarketingHeader />
      <DemoTourBar />

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="border-b border-border-subtle">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28 lg:py-32">
            <div className="max-w-3xl space-y-6">
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-fg-muted">
                Autonomous Capital Infrastructure · Built on Cardano
              </p>

              <h1 className="text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-fg-primary sm:text-5xl lg:text-6xl">
                Your capital.
                <br />
                Your rules.
                <br />
                Autonomous execution.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-fg-secondary sm:text-lg">
                Policy-controlled smart vaults on Cardano, designed to automate
                portfolio rebalancing without surrendering custody.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/app"
                  className="inline-flex h-11 items-center gap-2 rounded-md bg-accent px-5 text-sm font-medium text-accent-fg transition-opacity hover:opacity-90"
                >
                  Launch App
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex h-11 items-center gap-2 rounded-md border border-border-strong bg-surface px-5 text-sm font-medium text-fg-primary transition-colors hover:bg-subtle"
                >
                  How it works
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Institutional thesis strip — no fake TVL or yield */}
            <div className="mt-16 grid grid-cols-1 gap-6 border-t border-border-subtle pt-8 sm:grid-cols-3">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-fg-muted">
                  Execution Model
                </div>
                <div className="mt-1.5 text-sm font-medium text-fg-primary">
                  AI proposes. Cardano enforces. You remain in control.
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-fg-muted">
                  Settlement Layer
                </div>
                <div className="mt-1.5 text-sm font-medium text-fg-primary">
                  Cardano eUTxO · Plutus V3 · CIP-57 Blueprint
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-fg-muted">
                  Current Release Status
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm font-medium text-fg-primary">
                  <span>M05-B · CIP-30 Read-Only</span>
                  <Badge variant="demo">SIGNING DISABLED</Badge>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works / Architecture */}
        <section
          id="how-it-works"
          className="border-b border-border-subtle bg-surface/50"
        >
          <div
            id="architecture"
            className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 space-y-10"
          >
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">
                System Architecture
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-3xl">
                Strict separation between proposal, custody, and verification.
              </h2>
              <p className="text-sm leading-relaxed text-fg-secondary">
                Every rebalance flows through five bounded layers so the
                quantitative engine never holds keys and Cardano rejects any
                transition that violates owner-signed limits.
              </p>
            </div>

            <ArchitectureFlow />
          </div>
        </section>

        {/* Security Guarantees */}
        <section id="security" className="border-b border-border-subtle">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">
                Security Invariants (M01)
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-3xl">
                Engineered for verifiable capital control.
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle sm:grid-cols-2">
              {GUARANTEES.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="bg-surface p-6 space-y-2.5">
                    <Icon
                      className="h-4 w-4 text-fg-secondary"
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
                      {item.title}
                    </h3>
                    <p className="text-xs leading-relaxed text-fg-secondary">
                      {item.body}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border-subtle bg-surface p-6">
              <div className="space-y-1">
                <h3 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                  Inspect the Vault Interface
                </h3>
                <p className="text-xs text-fg-secondary">
                  Explore portfolio controls, policy guardrails, and the demo
                  vault creation flow with labelled M01 fixtures.
                </p>
              </div>
              <Link
                href="/app"
                className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-xs font-medium text-accent-fg hover:opacity-90"
              >
                Launch App
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-fg-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span>·</span>
            <span>Built on Cardano</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/app" className="hover:text-fg-primary">
              Dashboard
            </Link>
            <Link href="/app/vaults/new" className="hover:text-fg-primary">
              Create Vault
            </Link>
            <Link href="/app/strategy" className="hover:text-fg-primary">
              Strategy
            </Link>
            <Link href="/app/activity" className="hover:text-fg-primary">
              Activity
            </Link>
            <span className="font-mono text-[11px]">
              M05 Checkpoint A · Demo Fixtures Only
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
