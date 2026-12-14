"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Cpu,
  LayoutDashboard,
  Menu,
  Plus,
  Shield,
  Vault,
  X,
} from "lucide-react";
import { BrandMark } from "./brand-mark";
import { DemoTourBar } from "./demo-tour-bar";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useDataSource } from "@/components/data/data-source-provider";
import { DataSourceSwitcher } from "@/components/data/data-source-switcher";
import { LiveStatusStrip } from "@/components/data/live-status-strip";
import { WalletConnectButton } from "@/components/wallet/wallet-connect-button";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/app", label: "Overview", icon: LayoutDashboard, exact: true },
  {
    href: "/app/vaults/vault-ada-usdm-01",
    label: "Vaults",
    icon: Vault,
    matchPrefix: "/app/vaults",
    excludeExact: "/app/vaults/new",
  },
  {
    href: "/app/vaults/vault-ada-usdm-01/policies",
    label: "Policies",
    icon: Shield,
    matchSuffix: "/policies",
  },
  { href: "/app/strategy", label: "Strategy", icon: Cpu, exact: false },
  { href: "/app/activity", label: "Activity", icon: Activity, exact: false },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { mode } = useDataSource();
  const [guide, setGuide] = useState(false);
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isNavActive = (item: (typeof NAV_ITEMS)[number]) => {
    if (item.exact) return pathname === item.href;
    if (item.matchSuffix) return pathname.endsWith(item.matchSuffix);
    if (item.matchPrefix) {
      if (item.excludeExact && pathname === item.excludeExact) return false;
      if (pathname.endsWith("/policies")) return false;
      return pathname.startsWith(item.matchPrefix);
    }
    return pathname.startsWith(item.href);
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg-primary">
      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Application navigation"
          className="hidden w-60 shrink-0 flex-col border-r border-border-subtle bg-surface lg:flex"
        >
          <div className="flex h-14 items-center justify-between border-b border-border-subtle px-5">
            <Link href="/" aria-label="MANDATE Landing">
              <BrandMark />
            </Link>
          </div>

          <div className="flex flex-1 flex-col justify-between p-3">
            <nav className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors",
                      active
                        ? "bg-subtle text-fg-primary"
                        : "text-fg-muted hover:bg-subtle/60 hover:text-fg-primary",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}

              <div className="pt-3">
                <Link
                  href="/app/vaults/new"
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors",
                    pathname === "/app/vaults/new"
                      ? "border-accent bg-accent text-accent-fg"
                      : "border-border-strong bg-surface text-fg-primary hover:bg-subtle",
                  )}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Vault
                </Link>
              </div>
            </nav>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 py-3 border-b border-border-subtle bg-surface/95 px-4 backdrop-blur-sm sm:px-6">
            <div className="flex items-center gap-3 min-w-0 lg:hidden">
              <button
                type="button"
                aria-label={
                  mobileOpen ? "Close navigation menu" : "Open navigation menu"
                }
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((prev) => !prev)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-subtle text-fg-secondary hover:bg-subtle hover:text-fg-primary lg:hidden"
              >
                {mobileOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <Link
                href="/"
                className="lg:hidden shrink-0"
                aria-label="MANDATE Landing"
              >
                <BrandMark />
              </Link>
            </div>

            <Dialog open={guide} onOpenChange={setGuide}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(230,237,245,0.08)] bg-[#0F131C] px-3 py-1.5 text-[11px] font-medium text-[#E6EDF5]">
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full bg-[#F59E0B]"
                  />
                  {mode === "LIVE" ? "Read-only" : "Yaci / Demo"} · Preprod
                  &amp; Mainnet Locked
                </span>
                <DialogTrigger className="cursor-pointer rounded px-1 py-2 text-xs text-fg-muted hover:text-brand">
                  Gate &amp; details
                </DialogTrigger>
              </div>
              <DialogContent className="inset-y-0 right-0 left-auto h-dvh w-full max-w-md translate-x-0 translate-y-0 overflow-y-auto rounded-none">
                <DialogTitle>Sandbox guide</DialogTitle>
                <DialogDescription>
                  Preprod and Mainnet signing and submission are disabled. The
                  demo uses simulated data.
                </DialogDescription>
                <DemoTourBar onNavigate={() => setGuide(false)} />
              </DialogContent>
            </Dialog>
            <div className="flex flex-wrap items-center gap-2">
              <DataSourceSwitcher />
              <WalletConnectButton />
              <ThemeToggle />
            </div>
          </header>

          {/* Mobile Drawer */}
          {mobileOpen && (
            <nav
              aria-label="Mobile navigation"
              className="border-b border-border-subtle bg-surface px-4 py-3 lg:hidden"
            >
              <div className="flex flex-col gap-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isNavActive(item);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium",
                        active
                          ? "bg-subtle text-fg-primary"
                          : "text-fg-muted hover:bg-subtle hover:text-fg-primary",
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </Link>
                  );
                })}
                <Link
                  href="/app/vaults/new"
                  onClick={() => setMobileOpen(false)}
                  className="mt-1 flex items-center gap-2.5 rounded-md border border-border-strong px-3 py-2 text-sm font-medium text-fg-primary"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create Vault (Demo Flow)
                </Link>
              </div>
            </nav>
          )}

          <main
            id="main-content"
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-8"
          >
            <LiveStatusStrip>{children}</LiveStatusStrip>
          </main>
        </div>
      </div>
    </div>
  );
}
