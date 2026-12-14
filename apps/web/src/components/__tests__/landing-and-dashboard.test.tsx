import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import LandingPage from "@/app/page";
import DashboardPage from "@/app/app/page";
import { ThemeProvider } from "@/components/theme/theme-provider";

describe("LandingPage and DashboardPage", () => {
  it("renders exact MANDATE hero copy, CTAs, and policy workflow without a11y violations", async () => {
    const { container } = render(
      <ThemeProvider>
        <LandingPage />
      </ThemeProvider>,
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /Smart vaults for delegated rebalancing on Cardano\./i,
    );
    expect(
      screen.getByText(
        /Delegate rebalancing to an agent without giving up custody. Approve limits once; Aiken validators enforce them on every order\./i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Launch App/i }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByRole("link", { name: /How it works/i }).length,
    ).toBeGreaterThanOrEqual(1);

    for (const metric of ["149", "15", "365d"])
      expect(screen.getByText(metric)).toBeInTheDocument();
    expect(
      screen.getByText(/Preprod and Mainnet execution remain disabled/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Owner & Policy" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Engine & HOLD Rules" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Cardano Enforcement" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "DAO & Treasury Teams" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Pilot & Scope" }),
    ).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });

  it("renders Dashboard with explicit demo attribution and custody split without a11y violations", async () => {
    const { container } = render(<DashboardPage />);

    expect(screen.getAllByText(/DEMO DATA/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Portfolio Value/i)).toBeInTheDocument();
    expect(screen.getByText(/Daily Capital Budget/i)).toBeInTheDocument();
    expect(screen.getByText(/Remaining Tx Allowance/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Committed \(Pending Order\)/i),
    ).toBeInTheDocument();

    const a11y = await axe.run(container);
    expect(a11y.violations).toHaveLength(0);
  });
});
