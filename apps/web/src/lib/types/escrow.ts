/**
 * MANDATE M02-D On-Chain Escrow ABI Types
 *
 * Synchronized 1:1 with PR #9 (`1abf0d16c5823db8e4c63b72c240ba04ef0e8455`):
 * - `on-chain/lib/vault/model.ak` (`EscrowDatum`, `EscrowAction`)
 * - `off-chain/src/vault/lifecycle.ts` (`markerName`, `escrowDeployment`)
 * - `docs/M02_CHECKPOINT_D.md`
 *
 * IMPORTANT:
 * M02-D verifies atomic Submit/Settle/Cancel exclusively against the Yaci
 * devnet test escrow adapter (`test_escrow.test_escrow.mint`). It is NOT a
 * live Minswap V2 DEX integration. Preprod and Mainnet remain NO-GO.
 */

import type {
  AssetId,
  AssetName,
  Bech32Address,
  Credential,
  OutputReference,
  PendingOrder,
  PolicyId,
} from "./m01";

/**
 * Exact mirror of `pub type EscrowDatum` in `on-chain/lib/vault/model.ak` (PR #9).
 */
export interface EscrowDatum {
  source: OutputReference;
  vault_policy: PolicyId;
  thread_name: AssetName;
  policy_version: number;
  receiver: Bech32Address;
  canceller: Credential;
  offer: AssetId;
  ask: AssetId;
  order: PendingOrder;
}

/**
 * Exact mirror of `pub type EscrowAction` in `on-chain/lib/vault/model.ak` (PR #9).
 * Constructor indices: OpenOrder = 0, ResolveOrder = 1.
 */
export type EscrowActionType = "OpenOrder" | "ResolveOrder";

export type EscrowAdapterKind = "YACI_TEST_ESCROW";

export type EscrowReadinessState =
  | "YACI_DEVNET_ONLY"
  | "UNAVAILABLE_PREPROD";

export interface EscrowAdapterReadiness {
  readonly status: EscrowReadinessState;
  readonly adapterKind: EscrowAdapterKind;
  readonly isLiveDexIntegration: false;
  readonly preprodGo: false;
  readonly mainnetGo: false;
  readonly reason: string;
}

export const M02_D_ESCROW_READINESS: EscrowAdapterReadiness = {
  status: "YACI_DEVNET_ONLY",
  adapterKind: "YACI_TEST_ESCROW",
  isLiveDexIntegration: false,
  preprodGo: false,
  mainnetGo: false,
  reason:
    "M02-D Submit/Settle/Cancel is verified only with the Yaci test escrow adapter (NOT Minswap V2). Preprod and Mainnet remain NO-GO.",
};
