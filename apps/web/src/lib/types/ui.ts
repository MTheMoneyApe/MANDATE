import type {
  AssetId,
  DecimalString,
  OracleDatum,
  PosixMs,
  RebalanceIntent,
  VaultActionType,
  VaultDatum,
} from "./m01";

export interface AssetMetadata {
  id: AssetId;
  ticker: string;
  name: string;
  decimals: number;
  /** Indicative USD price in DEMO DATA only. */
  demoUsdPrice: number;
}

export interface AssetHolding {
  asset: AssetMetadata;
  /** Free balance currently held inside the Vault UTxO. */
  vaultFreeAtoms: DecimalString;
  /** Balance currently locked in an active PendingOrder escrow (outside the Vault UTxO). */
  escrowCommittedAtoms: DecimalString;
  /** Target allocation percentage (0–100) for the strategy display. */
  targetWeightPct: number;
}

export type SecurityConditionCode =
  | "PENDING_ORDER_ACTIVE"
  | "AGENT_REVOKED"
  | "AGENT_EXPIRED"
  | "BUDGET_EXHAUSTED"
  | "TRADES_EXHAUSTED"
  | "ORACLE_STALE"
  | "POLICY_VIOLATION"
  | "TX_PENDING"
  | "TX_FAILED";

export interface SecurityAlertItem {
  code: SecurityConditionCode;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  actionBlocked?: string;
}

export interface VaultRecord {
  id: string;
  name: string;
  threadNftPolicy: string;
  threadNftName: string;
  vaultRef: { transaction_id: string; output_index: number };
  datum: VaultDatum;
  oracleDatum: OracleDatum;
  offerAsset: AssetMetadata;
  askAsset: AssetMetadata;
  holdings: AssetHolding[];
  /** Total indicative portfolio value in USD (DEMO DATA). */
  demoPortfolioValueUsd: number;
  /** Free capital held directly in vault UTxO in USD (DEMO DATA). */
  demoVaultFreeValueUsd: number;
  /** Capital committed to pending escrow order in USD (DEMO DATA). */
  demoEscrowCommittedValueUsd: number;
  lastRebalanceAtMs: PosixMs | null;
  lastRebalanceSummary: string | null;
  isDemoData: boolean;
}

export type ProposalEvaluationStatus =
  | "ELIGIBLE"
  | "HOLD_INSUFFICIENT_HISTORY"
  | "POLICY_VIOLATION"
  | "ORACLE_STALE"
  | "AGENT_UNAVAILABLE";

export interface StrategyProposal {
  id: string;
  vaultId: string;
  vaultName: string;
  createdAtMs: PosixMs;
  status: ProposalEvaluationStatus;
  reason: string;
  observationCount: number;
  minRequiredObservations: number;
  currentDriftBps: number;
  driftThresholdBps: number;
  intent: RebalanceIntent | null;
  offerTicker: string;
  askTicker: string;
  offerDecimals: number;
  askDecimals: number;
  mandatoryMinOutAtoms: DecimalString | null;
  isDemoData: true;
}

export type ActivityStatus = "DEMO_CONFIRMED" | "DEMO_PENDING" | "POLICY_REJECTED" | "TX_FAILED";

export interface ActivityEvent {
  id: string;
  vaultId: string;
  vaultName: string;
  action: VaultActionType;
  status: ActivityStatus;
  timestampMs: PosixMs;
  nonceAfter: number;
  policyVersionAfter: number;
  oracleSequence?: number;
  actor: "Owner" | "Agent" | "Keeper" | "Donor";
  summary: string;
  assetDelta: string;
  invariantNote: string;
  /** Explicitly prefixed demo identifier — never a live mainnet/preprod tx hash. */
  demoRefId: string;
  isDemoData: true;
}

export interface PortfolioHistoryPoint {
  date: string;
  totalUsd: number;
  vaultFreeUsd: number;
  escrowUsd: number;
}

export interface OracleObservationPoint {
  sequence: number;
  time: string;
  price: number;
  upperBand: number;
  lowerBand: number;
}
