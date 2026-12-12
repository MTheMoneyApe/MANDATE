import { DemoWalletAdapter, MockMandateAdapter } from "./mock-adapter";
import type { MandateDataAdapter } from "./interface";
import type { WalletAdapter } from "@/lib/types/wallet";

/**
 * Active frontend adapters.
 *
 * Replaceable seam: swap `MockMandateAdapter` and `DemoWalletAdapter` with
 * read-only indexer + CIP-30/MeshJS adapters in future checkpoints without
 * modifying page or component implementations.
 */
export const mandateAdapter: MandateDataAdapter = new MockMandateAdapter();
export const walletAdapter: WalletAdapter = new DemoWalletAdapter();

export type { MandateDataAdapter } from "./interface";
export { DEMO_ASSETS, DEMO_REFERENCE_NOW_MS } from "./mock-data";
