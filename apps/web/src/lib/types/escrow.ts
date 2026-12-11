/**
 * Forward-compatible M02-D Escrow Integration Seam.
 *
 * IMPORTANT (M05-B / M02-C):
 * M02-D escrow validator and DEX adapter ABI are NOT yet finalized.
 * These interfaces define the UI/adapter boundary only without inventing
 * final on-chain escrow datum or redeemer encodings.
 */

import type { DecimalString, OutputReference, PosixMs } from "./m01";

export type EscrowReadinessState = "M02_D_PENDING" | "UNAVAILABLE";

export interface EscrowOrderSummary {
  vaultRef: OutputReference;
  markerName: string;
  offeredAtoms: DecimalString;
  minOutAtoms: DecimalString;
  orderDepositLovelace: DecimalString;
  batcherFeeLovelace: DecimalString;
  expiresAtMs: PosixMs;
  /** Distinguishes capital locked in escrow from free capital inside the vault UTxO. */
  custodyLocation: "ESCROW_COMMITTED";
}

export interface EscrowAdapterReadiness {
  readonly status: EscrowReadinessState;
  readonly submitEnabled: false;
  readonly settleEnabled: false;
  readonly cancelEnabled: false;
  readonly reason: string;
}

export interface EscrowAdapter {
  getReadiness(): EscrowAdapterReadiness;
  getCommittedOrder(vaultId: string): EscrowOrderSummary | null;
}

export const M02_D_PENDING_ESCROW_READINESS: EscrowAdapterReadiness = {
  status: "M02_D_PENDING",
  submitEnabled: false,
  settleEnabled: false,
  cancelEnabled: false,
  reason:
    "M02-D escrow validator and atomic settlement/cancellation ABI are pending implementation. Delegated execution remains NO-GO.",
};
