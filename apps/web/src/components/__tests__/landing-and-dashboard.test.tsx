import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import LandingPage from "@/app/page";
import DashboardPage from "@/app/app/page";
import { ThemeProvider } from "@/components/theme/theme-provider";

describe("LandingPage and DashboardPage", () => {
  it("renders exact MANDATE hero copy, CTAs, and 5-layer architecture without a11y violations", async () => {
    const { container } = render(
      <ThemeProvider>
        <LandingPage />
      </ThemeProvider>
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /Your capital\..*Your rules\..*Autonomous execution\./i
    );
    expect(
      screen.getByText(
        /Policy-controlled smart vaults on Cardano, designed to automate portfolio rebalancing without surrendering custody\./i
      )
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Launch App/i }).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByRole("link", { name: /How it works/i }).length
    ).toBeGreaterThanOrEqual(1);

    // Relationship nodes
    expect(screen.getByRole("heading", { name: "User" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Smart Vault" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Financial Policies" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Quant Engine" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Cardano" })
    ).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });

  it("renders Dashboard with explicit DEMO DATA badges and custody split without a11y violations", async () => {
    const { container } = render(<DashboardPage />);

    expect(screen.getAllByText(/DEMO DATA/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Portfolio Value/i)).toBeInTheDocument();
    expect(screen.getByText(/Daily Capital Budget/i)).toBeInTheDocument();
    expect(screen.getByText(/Remaining Tx Allowance/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Committed \(Pending Order\)/i)
    ).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });
});
