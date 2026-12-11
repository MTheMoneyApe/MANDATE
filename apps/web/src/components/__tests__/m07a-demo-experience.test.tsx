import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { DemoTourBar, DEMO_TOUR_STEPS } from "@/components/layout/demo-tour-bar";
import { ActivityLedger } from "@/components/activity/activity-ledger";
import { DemoBanner } from "@/components/ui/demo-banner";
import { DataSourceProvider } from "@/components/data/data-source-provider";
import { DataSourceSwitcher } from "@/components/data/data-source-switcher";
import { LiveStatusStrip } from "@/components/data/live-status-strip";
import { WalletProvider } from "@/components/wallet/wallet-provider";
import { TxReviewPanel } from "@/components/vault/tx-review-panel";
import { QuantEngineStatus } from "@/components/strategy/quant-engine-status";
import { mandateAdapter } from "@/lib/adapters";

let mockPathname = "/";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

describe("M07-A Demo Experience, Badges, and Empty/Error States", () => {
  beforeEach(() => {
    mockPathname = "/";
    vi.restoreAllMocks();
  });

  it("renders 3-Minute Demo Guide with 7 routes, security notes, and zero a11y violations", async () => {
    mockPathname = "/app/vaults/vault-ada-iag-02";
    const { container } = render(<DemoTourBar />);

    expect(screen.getByText(/3-Min Demo/i)).toBeInTheDocument();
    expect(screen.getByText(/4\/7/i)).toBeInTheDocument();
    expect(screen.getByText("YACI")).toBeInTheDocument();

    const toggleBtn = screen.getByRole("button", { name: /Guide Notes/i });
    fireEvent.click(toggleBtn);

    expect(
      screen.getByText(/Free vault capital stays under owner control/i)
    ).toBeInTheDocument();
    expect(DEMO_TOUR_STEPS).toHaveLength(7);

    for (const step of DEMO_TOUR_STEPS) {
      expect(screen.getByText(step.shortLabel)).toBeInTheDocument();
    }

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("renders ActivityLedger empty state with Reset filters button when 0 events match", async () => {
    const events = mandateAdapter.getActivity();
    const { container } = render(<ActivityLedger events={events} />);

    // Filter to a combination with 0 matches
    const vaultSelect = screen.getByLabelText(/Vault/i);
    fireEvent.change(vaultSelect, { target: { value: "vault-ada-usdm-01" } });
    fireEvent.click(screen.getByRole("button", { name: /Demo Pending/i }));

    expect(
      screen.getByText(/No activity events match the active filters/i)
    ).toBeInTheDocument();

    const resetBtn = screen.getByRole("button", { name: /Reset filters/i });
    expect(resetBtn).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);

    fireEvent.click(resetBtn);
    expect(
      screen.queryByText(/No activity events match the active filters/i)
    ).not.toBeInTheDocument();
  });

  it("renders honest DEMO and UNAVAILABLE badges across DemoBanner, DataSourceSwitcher, and LiveStatusStrip", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "UNAVAILABLE",
          code: "VAULT_DEPLOYMENT_UNAVAILABLE",
          provider: "unconfigured",
          network: "preprod",
          reason: "Preprod provider not configured in this environment.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const { container } = render(
      <WalletProvider>
        <DataSourceProvider>
          <DemoBanner compact />
          <DataSourceSwitcher />
          <LiveStatusStrip>
            <div>Demo Content</div>
          </LiveStatusStrip>
        </DataSourceProvider>
      </WalletProvider>
    );

    expect(screen.getAllByText("DEMO").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Demo Content")).toBeInTheDocument();

    // Switch to LIVE -> should fail closed as UNAVAILABLE and hide Demo Content
    fireEvent.click(screen.getByRole("button", { name: "LIVE" }));

    await waitFor(() => {
      expect(screen.getByText(/LIVE Preprod Data Mode/i)).toBeInTheDocument();
    });

    expect(screen.queryByText("Demo Content")).not.toBeInTheDocument();
    expect(screen.getByText(/Silent mock fallback: DISABLED/i)).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("renders TxReviewPanel empty-state hint, PREPROD/YACI badges, and inline error retry", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network down"));

    const { container } = render(
      <WalletProvider>
        <TxReviewPanel actions={["CreateVault", "Deposit"]} />
      </WalletProvider>
    );

    expect(screen.getByText("PREPROD")).toBeInTheDocument();
    expect(
      screen.getByText(/Swaps settle against a local simulated CPMM escrow/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Select an action and target environment/i)
    ).toBeInTheDocument();

    // Switch to Yaci DevKit
    const envSelect = screen.getByLabelText(/Target Environment/i);
    fireEvent.change(envSelect, { target: { value: "yaci-devnet" } });
    expect(screen.getByText("YACI")).toBeInTheDocument();

    // Trigger error state
    fireEvent.click(
      screen.getByRole("button", { name: /Prepare Transaction Review/i })
    );

    await waitFor(() => {
      expect(
        screen.getAllByText(/Unable to contact \/api\/transactions\/prepare/i)
          .length
      ).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });

  it("renders QuantEngineStatus with UNAVAILABLE badge and pre-probe empty hint", async () => {
    const { container } = render(<QuantEngineStatus />);

    expect(screen.getAllByText("UNAVAILABLE").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Not probed yet/i)).toBeInTheDocument();

    const results = await axe.run(container);
    expect(results.violations).toHaveLength(0);
  });
});
