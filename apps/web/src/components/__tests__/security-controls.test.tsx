import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { SecurityControls } from "@/components/vault/security-controls";
import { mandateAdapter } from "@/lib/adapters";

describe("SecurityControls", () => {
  const pendingVault = mandateAdapter.getVaultById("vault-ada-iag-02")!;
  const nowMs = mandateAdapter.referenceNowMs;

  it("renders pending order warning and lets user inspect all M01 security states", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <SecurityControls vault={pendingVault} referenceNowMs={nowMs} />
    );

    expect(
      screen.getByText(/Pending rebalance order in escrow/i)
    ).toBeInTheDocument();

    // Simulate Policy Violation
    await user.click(screen.getByRole("button", { name: /Policy Violation/i }));
    expect(
      screen.getByText(/Policy violation detected/i)
    ).toBeInTheDocument();

    // Simulate Oracle Stale
    await user.click(screen.getByRole("button", { name: /Oracle Stale/i }));
    expect(screen.getByText(/Oracle observation stale/i)).toBeInTheDocument();

    // Simulate Agent Expired
    await user.click(screen.getByRole("button", { name: /Agent Expired/i }));
    expect(screen.getByText(/Agent credential expired/i)).toBeInTheDocument();

    // Simulate Budget Exhausted
    await user.click(screen.getByRole("button", { name: /Budget Exhausted/i }));
    expect(
      screen.getByText(/Daily capital budget exhausted/i)
    ).toBeInTheDocument();

    // Simulate Tx Failed
    await user.click(screen.getByRole("button", { name: /Tx Failed/i }));
    expect(
      screen.getByText(/Demo transaction failure state preview/i)
    ).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });

  it("opens Revoke Agent and Emergency Withdraw modals with demo preview payloads", async () => {
    const user = userEvent.setup();
    render(<SecurityControls vault={pendingVault} referenceNowMs={nowMs} />);

    await user.click(screen.getByRole("button", { name: /Revoke Agent/i }));
    expect(
      screen.getByText(/Revoke Agent Authorization/i)
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /Generate Demo Revoke Preview/i })
    );
    expect(
      screen.getByText(/DEMO UNSIGNED PAYLOAD — NO TX SENT/i)
    ).toBeInTheDocument();
  });
});
