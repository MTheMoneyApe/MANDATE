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
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { DemoBanner } from "@/components/ui/demo-banner";
import { Badge } from "@/components/ui/badge";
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
      <DemoBanner compact />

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
                        : "text-fg-muted hover:bg-subtle/60 hover:text-fg-primary"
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
                      : "border-border-strong bg-surface text-fg-primary hover:bg-subtle"
                  )}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Vault
                </Link>
              </div>
            </nav>

            <div className="space-y-2 border-t border-border-subtle pt-3 text-[11px] text-fg-muted">
              <div className="flex items-center justify-between px-2">
                <span>Network</span>
                <span className="font-mono text-fg-secondary">OFFLINE DEMO</span>
              </div>
              <div className="flex items-center justify-between px-2">
                <span>Spec ABI</span>
                <span className="font-mono text-fg-secondary">M01 · V1</span>
              </div>
              <div className="flex items-center justify-between px-2">
                <span>Writes</span>
                <span className="font-mono text-[var(--status-warning)]">
                  DISABLED
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border-subtle bg-surface/95 px-4 backdrop-blur-sm sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((prev) => !prev)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle text-fg-secondary hover:bg-subtle hover:text-fg-primary lg:hidden"
              >
                {mobileOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <Link href="/" className="lg:hidden" aria-label="MANDATE Landing">
                <BrandMark />
              </Link>
              <span className="hidden text-xs text-fg-muted lg:inline">
                Autonomous Capital Infrastructure · Built on Cardano
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <Badge variant="neutral" className="hidden font-mono sm:inline-flex">
                CIP-30: DEMO MODE
              </Badge>
              <Link
                href="/app/vaults/new"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 lg:hidden"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Vault</span>
              </Link>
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
                          : "text-fg-muted hover:bg-subtle hover:text-fg-primary"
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
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
