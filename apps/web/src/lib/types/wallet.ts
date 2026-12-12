/**
 * Future-ready CIP-30 & MeshJS Wallet Adapter Contract.
 *
 * IMPORTANT (M05 Checkpoint A):
 * Live wallet connections, signing, and transaction submission are intentionally
 * disabled. Only the explicitly labelled DemoWalletAdapter is active.
 */

export type SupportedWalletId = "eternl" | "lace" | "vespr" | "nami";

export interface WalletDescriptor {
  id: SupportedWalletId;
  name: string;
  networkSupport: ("preprod" | "preview" | "mainnet" | "devnet")[];
  isDemoOnly: boolean;
}

export interface ConnectedWalletState {
  mode: "disconnected" | "demo";
  walletId: SupportedWalletId | null;
  walletName: string | null;
  address: string | null;
  paymentKeyHash: string | null;
  networkLabel: "DEMO SANDBOX (NO CHAIN CONNECTION)";
}

export interface UnsignedTransactionPreview {
  action: string;
  isDemoPreview: true;
  network: "none";
  note: string;
  payload: Record<string, unknown>;
}

/**
 * Replaceable interface for future CIP-30 + MeshJS integration.
 * In M05-A, `signAndSubmit` is deliberately omitted to prevent accidental writes.
 */
export interface WalletAdapter {
  readonly isDemo: boolean;
  listAvailableWallets(): WalletDescriptor[];
  connectDemoWallet(walletId: SupportedWalletId): Promise<ConnectedWalletState>;
  disconnect(): Promise<ConnectedWalletState>;
  buildUnsignedPreview(
    action: string,
    payload: Record<string, unknown>
  ): UnsignedTransactionPreview;
}
