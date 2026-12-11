import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import {
  DemoTourBar,
  DEMO_LIFECYCLE_STEPS,
  EXECUTION_ENVIRONMENT_MODES,
} from "@/components/layout/demo-tour-bar";
import { QuantEngineStatus } from "@/components/strategy/quant-engine-status";
import { quantClient } from "@/lib/quant/client";

vi.mock("next/navigation", () => ({
  usePathname: () => "/app",
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DemoTourBar (M07-B 8-step lifecycle guide)", () => {
  it("renders all 8 lifecycle steps in exact order", () => {
    expect(DEMO_LIFECYCLE_STEPS.map((s) => s.label)).toEqual([
      "Create Vault",
      "Deposit",
      "Policy",
      "Agent",
      "Proposal",
      "Rebalance",
      "Revoke",
      "Recovery",
    ]);

    render(<DemoTourBar />);

    for (const step of DEMO_LIFECYCLE_STEPS) {
      const link = screen.getByRole("link", {
        name: new RegExp(`${step.step}\\.\\s*${step.label}`, "i"),
      });
      expect(link).toBeTruthy();
      expect(link.getAttribute("href")).toBe(step.href);
    }
  });

  it("explicitly distinguishes DEMO, YACI, PREPROD, and UNAVAILABLE modes and Preprod/Mainnet signing lock", () => {
    expect(EXECUTION_ENVIRONMENT_MODES.map((m) => m.code)).toEqual([
      "DEMO",
      "YACI",
      "PREPROD",
      "UNAVAILABLE",
    ]);

    render(<DemoTourBar />);

    const modesRegion = screen.getByLabelText("Execution environment modes");
    expect(modesRegion.textContent).toContain("DEMO");
    expect(modesRegion.textContent).toContain("YACI");
    expect(modesRegion.textContent).toContain("PREPROD");
    expect(modesRegion.textContent).toContain("UNAVAILABLE");
    expect(modesRegion.textContent).toContain("canSign=false, canSubmit=false");
    expect(screen.getByText(/Preprod\/Mainnet signTx=OFF/i)).toBeTruthy();
  });

  it("updates active step when a lifecycle step is clicked", () => {
    render(<DemoTourBar />);

    const recoveryLink = screen.getByRole("link", { name: /8\.\s*Recovery/i });
    fireEvent.click(recoveryLink);

    expect(recoveryLink.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText(/Step 8\/8: Recovery/i)).toBeTruthy();
  });
});

describe("QuantEngineStatus (M07-B backend availability vs authenticated market data)", () => {
  it("explicitly distinguishes Quant Engine backend availability from authenticated on-chain market/oracle data when /api/quant/health returns LIVE", async () => {
    vi.spyOn(quantClient, "getHealth").mockResolvedValueOnce({
      status: "LIVE",
      abiVersion: "3.0.0",
      reason: "Quant Engine responded HTTP 200.",
    });

    render(<QuantEngineStatus />);

    fireEvent.click(screen.getByRole("button", { name: /Check \/health/i }));

    await waitFor(() => {
      expect(screen.getByTestId("quant-live-distinction")).toBeTruthy();
    });

    expect(screen.getByText("BACKEND LIVE")).toBeTruthy();
    expect(screen.getByText("MARKET/ORACLE DATA: NOT AUTHENTICATED")).toBeTruthy();
    expect(
      screen.getByText(/Quant Engine Backend Availability: LIVE/i)
    ).toBeTruthy();
    expect(
      screen.getByText(/Authenticated On-Chain Market\/Oracle Data: NOT VERIFIED/i)
    ).toBeTruthy();
  });

  it("does not display LIVE distinction block when /api/quant/health returns UNAVAILABLE", async () => {
    vi.spyOn(quantClient, "getHealth").mockResolvedValueOnce({
      status: "UNAVAILABLE",
      reason: "Quant Engine unreachable.",
    });

    render(<QuantEngineStatus />);

    fireEvent.click(screen.getByRole("button", { name: /Check \/health/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    expect(screen.queryByTestId("quant-live-distinction")).toBeNull();
    expect(screen.queryByText("BACKEND LIVE")).toBeNull();
  });
});
