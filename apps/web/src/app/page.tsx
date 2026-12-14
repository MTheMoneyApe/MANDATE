import Link from "next/link";
import {
  ArrowUpRight,
  SlidersHorizontal,
  Activity,
  ShieldCheck,
} from "lucide-react";
import { MarketingHeader } from "@/components/layout/marketing-header";
import { VaultLayers } from "@/components/landing/vault-layers";

const steps = [
  {
    icon: SlidersHorizontal,
    title: "Owner & Policy",
    text: "Choose assets, trade size, slippage and a daily budget. Only you can change the policy or revoke access.",
  },
  {
    icon: Activity,
    title: "Engine & HOLD Rules",
    text: "The engine returns HOLD for too few observations, stale or unverified prices, or excessive fees or price impact.",
  },
  {
    icon: ShieldCheck,
    title: "Cardano Enforcement",
    text: "A Thread NFT links vault states. Aiken enforces a single PendingOrder per vault (bound by order_id with zero extra token minting), oracle freshness, proceeds, and cancellation rules.",
  },
];

export default function LandingPage() {
  return (
    <>
      <MarketingHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl px-5 sm:px-6">
        <section className="grid items-center gap-6 pt-16 pb-8 md:grid-cols-[1.55fr_1fr] md:py-24">
          <div>
            <h1 className="text-[clamp(2.55rem,5.25vw,4.55rem)] leading-[1.04] font-medium tracking-[-.055em] text-balance">
              Smart vaults for delegated rebalancing{" "}
              <span className="text-brand">on Cardano.</span>
            </h1>
            <p className="mt-7 max-w-[64ch] text-base leading-relaxed text-fg-secondary">
              Delegate rebalancing to an agent without giving up custody.
              Approve limits once; Aiken validators enforce them on every order.
            </p>
            <div className="mt-9 flex items-center gap-7 text-sm font-medium">
              <Link
                href="/app"
                className="inline-flex items-center gap-3 rounded-xl bg-accent px-6 py-3.5 text-accent-fg hover:opacity-90"
              >
                Launch App <ArrowUpRight size={17} aria-hidden />
              </Link>
              <a
                href="https://github.com/MTheMoneyApe/MANDATE"
                className="inline-flex items-center gap-2 hover:text-brand"
              >
                GitHub <ArrowUpRight size={16} aria-hidden />
              </a>
            </div>
          </div>
          <VaultLayers />
        </section>
        <dl className="grid grid-cols-3 gap-3 border-y border-border-subtle py-8 sm:py-10">
          {[
            ["149", "Aiken Checks Passing"],
            ["15", "Confirmed Yaci E2E transactions"],
            ["365d", "Historical ADA/USD Data"],
          ].map(([value, label]) => (
            <div
              key={label}
              className="flex flex-col-reverse justify-end gap-2 text-center"
            >
              <dt className="text-xs text-fg-muted sm:text-sm">{label}</dt>
              <dd className="text-3xl tracking-tight text-brand tabular-nums sm:text-5xl">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <section id="how-it-works" className="scroll-mt-20 py-20 md:py-28">
          <h2 className="text-4xl font-medium tracking-tight">How it works</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            {steps.map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon
                  className="mb-5 text-brand"
                  strokeWidth={1.5}
                  aria-hidden
                />
                <h3 className="text-xl font-medium tracking-tight">{title}</h3>
                <p className="mt-3 leading-relaxed text-fg-secondary">{text}</p>
              </div>
            ))}
          </div>
        </section>
        <div
          id="pilot"
          className="grid scroll-mt-24 gap-5 pb-20 md:grid-cols-2"
        >
          {[
            [
              "DAO & Treasury Teams",
              "Rebalance ADA and stablecoins within agreed limits. Track approvals and see when the treasury team intervened.",
            ],
            [
              "Pilot & Scope",
              "Test a policy together on Yaci with a simulated exchange. Live oracle and Minswap verification are pending. Preprod and Mainnet execution remain disabled.",
            ],
          ].map(([title, text]) => (
            <section
              key={title}
              className="border border-border-subtle bg-surface p-8"
            >
              <h2 className="text-2xl tracking-tight">{title}</h2>
              <p className="mt-4 leading-relaxed text-fg-secondary">{text}</p>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
