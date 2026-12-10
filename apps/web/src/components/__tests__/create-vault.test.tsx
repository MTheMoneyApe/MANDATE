import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { CreateVaultWizard } from "@/components/vault/create-vault-wizard";

describe("CreateVaultWizard", () => {
  it("completes the 6-step demo flow without simulating live signing", async () => {
    const user = userEvent.setup();
    const { container } = render(<CreateVaultWizard />);

    // Step 1: Connect wallet (Demo)
    expect(screen.getByText(/1\. Connect Wallet \(Demo Flow\)/i)).toBeInTheDocument();
    expect(screen.getByText(/DEMO FLOW · NO LIVE SIGNING/i)).toBeInTheDocument();

    const continueBtn = screen.getByRole("button", { name: /Continue/i });
    expect(continueBtn).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Eternl/i }));
    expect(continueBtn).toBeEnabled();
    await user.click(continueBtn);

    // Step 2: Select assets
    expect(screen.getByText(/2\. Select Assets/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 3: Financial Policies
    expect(screen.getByText(/3\. Define Financial Policies/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 4: Agent Permissions
    expect(screen.getByText(/4\. Configure Agent Permissions/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 5: Review
    expect(screen.getByText(/5\. Review Vault Configuration/i)).toBeInTheDocument();
    expect(screen.getByText(/NO BLOCKCHAIN WRITE/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /Generate Demo Vault Preview/i })
    );

    // Step 6: Create Vault Preview
    expect(screen.getByText(/6\. Demo Vault Payload Assembled/i)).toBeInTheDocument();
    expect(screen.getByText(/DEMO PREVIEW · NOT BROADCAST/i)).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });
});
