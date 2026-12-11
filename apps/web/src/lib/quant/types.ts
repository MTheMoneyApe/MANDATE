import type { RebalanceIntent, VaultRecord } from "@/lib/types/ui-bridge";

export type QuantAvailabilityStatus = "LIVE" | "STALE" | "UNAVAILABLE";

export interface QuantHealthResponse {
  status: QuantAvailabilityStatus;
  abiVersion?: string;
  service?: string;
  timestampMs?: number;
  reason: string;
}

export interface QuantProposalRequest {
  vaultId: string;
  vaultRef: { transaction_id: string; output_index: number };
  threadNftUnit: string;
  expectedNonce: number;
  policyVersion: number;
}

export interface QuantProposalApiPayload {
  abiVersion: string;
  advisoryOnly: boolean;
  decision: "PROPOSE" | "HOLD";
  holdReason?: "INSUFFICIENT_HISTORY" | "DRIFT_WITHIN_BAND" | "POLICY_BOUND" | string;
  observationCount: number;
  vaultRef: { transaction_id: string; output_index: number };
  threadNftUnit: string;
  intent: RebalanceIntent | null;
  generatedAtMs: number;
}

export interface QuantProposalValidatedResult {
  status: QuantAvailabilityStatus;
  advisoryOnly: true;
  decision: "PROPOSE" | "HOLD" | "REJECTED";
  validationErrors: string[];
  payload?: QuantProposalApiPayload;
  reason: string;
}

export interface QuantBacktestRequest {
  pair: string;
  lookbackDays: number;
  driftThresholdBps: number;
}

export interface QuantBacktestResponse {
  status: QuantAvailabilityStatus;
  advisoryOnly: true;
  abiVersion?: string;
  fixture?: string;
  metrics?: {
    observationCount: number;
    rebalanceCount: number;
    estimatedTurnoverBps: number;
  };
  reason: string;
}

export interface QuantEngineClient {
  getHealth(): Promise<QuantHealthResponse>;
  requestProposal(
    req: QuantProposalRequest,
    vault: VaultRecord,
    nowMs?: number
  ): Promise<QuantProposalValidatedResult>;
  runBacktest(req: QuantBacktestRequest): Promise<QuantBacktestResponse>;
}
