import { WalletProvider } from "@/components/wallet/wallet-provider";
import { DataSourceProvider } from "@/components/data/data-source-provider";
import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import VaultDetailPage from "@/app/app/vaults/[id]/page";
import { DEMO_VAULTS } from "@/lib/adapters/mock-data";

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));

it("groups vault operations into five tabs and keeps the simulator available", async () => {
  render(
    <DataSourceProvider>
      <WalletProvider>
        {await VaultDetailPage({
          params: Promise.resolve({ id: DEMO_VAULTS[0].id }),
        })}
      </WalletProvider>
    </DataSourceProvider>,
  );
  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Overview",
    "Policy & Invariants",
    "Strategy & Backtest",
    "Adversarial Simulator",
    "Activity",
  ]);
  expect(
    screen.getByRole("tabpanel", { name: "Overview" }),
  ).toBeInTheDocument();
  fireEvent.mouseDown(tabs[3], { button: 0 });
  expect(
    screen.getByText(/CODE: SLIPPAGE_THRESHOLD_BREACH/i),
  ).toBeInTheDocument();
  fireEvent.mouseDown(tabs[4], { button: 0 });
  expect(screen.getByText("Vault Transition History")).toBeInTheDocument();
});
