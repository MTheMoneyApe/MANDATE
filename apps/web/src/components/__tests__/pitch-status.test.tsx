import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CreateVaultPage from "@/app/app/vaults/new/page";
import StrategyPage from "@/app/app/strategy/page";
import { AppShell } from "@/components/layout/app-shell";
import { DataSourceProvider } from "@/components/data/data-source-provider";
import { WalletProvider } from "@/components/wallet/wallet-provider";
import { ThemeProvider } from "@/components/theme/theme-provider";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/vaults/new" }));

it("shows demo locks, every preparation blocker and the gate drawer", async () => {
  const user = userEvent.setup();
  render(
    <ThemeProvider>
      <DataSourceProvider>
        <WalletProvider>
          <AppShell>
            <CreateVaultPage />
          </AppShell>
        </WalletProvider>
      </DataSourceProvider>
    </ThemeProvider>,
  );
  expect(
    screen.getByText("Yaci / Demo · Preprod & Mainnet Locked"),
  ).toBeVisible();
  for (const code of [
    "WALLET_DISCONNECTED",
    "NETWORK_UNVERIFIED",
    "VAULT_DEPLOYMENT_UNAVAILABLE",
  ]) {
    expect(screen.getByText(code)).toBeVisible();
  }
  expect(screen.queryByText("ABI_INCOMPATIBLE")).toBeNull();
  expect(screen.getByText(/Preparation locked/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Gate & details" }));
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Preprod and Mainnet signing and submission are disabled",
  );
});

it("keeps strategy advisory and an unprobed service unavailable", () => {
  const { container } = render(<StrategyPage />);
  expect(screen.getByText(/Vault ABI v4 · advisoryOnly: true/)).toBeVisible();
  expect(screen.getByText("NOT PROBED / UNAVAILABLE")).toBeVisible();
  expect(container).not.toHaveTextContent(/ABI v3/i);
});
