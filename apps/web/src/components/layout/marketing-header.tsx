"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Badge } from "@/components/ui/badge";

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border-subtle bg-canvas/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" aria-label="MANDATE Home">
            <BrandMark />
          </Link>
          <span className="hidden h-4 w-px bg-border-subtle sm:inline-block" />
          <span className="hidden text-xs text-fg-muted sm:inline">
            Built on Cardano
          </span>
        </div>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 text-xs font-medium text-fg-secondary md:flex"
        >
          <a href="#how-it-works" className="transition-colors hover:text-fg-primary">
            How it works
          </a>
          <a href="#architecture" className="transition-colors hover:text-fg-primary">
            Architecture
          </a>
          <a href="#security" className="transition-colors hover:text-fg-primary">
            Security
          </a>
        </nav>

        <div className="flex items-center gap-2.5">
          <Badge variant="demo" className="hidden sm:inline-flex">
            DEMO PREVIEW
          </Badge>
          <ThemeToggle />
          <Link
            href="/app"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90"
          >
            Launch App
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
