import type { MandateDataAdapter } from "./interface";
import {
  DEMO_ACTIVITY,
  DEMO_ORACLE_OBSERVATIONS,
  DEMO_PORTFOLIO_HISTORY,
  DEMO_PROPOSALS,
  DEMO_REFERENCE_NOW_MS,
  DEMO_VAULTS,
} from "./mock-data";
import type {
  ConnectedWalletState,
  SupportedWalletId,
  UnsignedTransactionPreview,
  WalletAdapter,
  WalletDescriptor,
} from "@/lib/types/wallet";

export class MockMandateAdapter implements MandateDataAdapter {
  readonly mode = "demo" as const;
  readonly referenceNowMs = DEMO_REFERENCE_NOW_MS;

  getVaults() {
    return DEMO_VAULTS;
  }

  getVaultById(id: string) {
    return DEMO_VAULTS.find((vault) => vault.id === id);
  }

  getProposals() {
    return DEMO_PROPOSALS;
  }

  getActivity(vaultId?: string) {
    if (!vaultId) return DEMO_ACTIVITY;
    return DEMO_ACTIVITY.filter((event) => event.vaultId === vaultId);
  }

  getPortfolioHistory() {
    return DEMO_PORTFOLIO_HISTORY;
  }

  getOracleObservations(vaultId: string) {
    return (
      DEMO_ORACLE_OBSERVATIONS[vaultId] ??
      DEMO_ORACLE_OBSERVATIONS["vault-ada-usdm-01"]
    );
  }
}

const DEMO_WALLETS: WalletDescriptor[] = [
  {
    id: "eternl",
    name: "Eternl",
    networkSupport: ["preprod", "preview", "mainnet"],
    isDemoOnly: true,
  },
  {
    id: "lace",
    name: "Lace",
    networkSupport: ["preprod", "preview", "mainnet"],
    isDemoOnly: true,
  },
  {
    id: "vespr",
    name: "VESPR",
    networkSupport: ["preprod", "mainnet"],
    isDemoOnly: true,
  },
];

export class DemoWalletAdapter implements WalletAdapter {
  readonly isDemo = true;

  listAvailableWallets(): WalletDescriptor[] {
    return DEMO_WALLETS;
  }

  async connectDemoWallet(
    walletId: SupportedWalletId
  ): Promise<ConnectedWalletState> {
    const wallet = DEMO_WALLETS.find((item) => item.id === walletId);
    return {
      mode: "demo",
      walletId,
      walletName: wallet?.name ?? walletId,
      address:
        "addr_test1qzm8d3k9w2p7x4n6r5t8v1y0z3c5m7j9k2l4p6q8r0s2t4u6v8w0x2y4z6",
      paymentKeyHash:
        "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c",
      networkLabel: "DEMO SANDBOX (NO CHAIN CONNECTION)",
    };
  }

  async disconnect(): Promise<ConnectedWalletState> {
    return {
      mode: "disconnected",
      walletId: null,
      walletName: null,
      address: null,
      paymentKeyHash: null,
      networkLabel: "DEMO SANDBOX (NO CHAIN CONNECTION)",
    };
  }

  buildUnsignedPreview(
    action: string,
    payload: Record<string, unknown>
  ): UnsignedTransactionPreview {
    return {
      action,
      isDemoPreview: true,
      network: "none",
      note: "DEMO PREVIEW ONLY — No CIP-30 signature requested and no transaction submitted to Cardano.",
      payload,
    };
  }
}
