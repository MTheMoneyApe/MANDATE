import type {
  DecimalString,
  OutputReference,
  RebalanceIntent,
  VaultActionType,
  VaultDatum,
} from "@/lib/types/m01";
import type { EscrowAdapterKind, EscrowDatum } from "@/lib/types/escrow";
import type { TxBlockReason } from "@/lib/domain/tx-gate";

/**
 * Full M05-C action set:
 * - 8 admin / lifecycle actions (RegisterAgent & RotateAgent map to on-chain UpdatePolicy)
 * - 3 delegated escrow lifecycle actions (SubmitRebalance, SettleRebalance, CancelRebalance)
 */
export type MandateUiAction =
  | "CreateVault"
  | "Deposit"
  | "RegisterAgent"
  | "RotateAgent"
  | "UpdatePolicy"
  | "RevokeAgent"
  | "EmergencyWithdraw"
  | "CloseVault"
  | "SubmitRebalance"
  | "SettleRebalance"
  | "CancelRebalance";

export type TargetChainEnvironment = "yaci-devnet" | "preprod" | "mainnet";

export interface TxInputSummary {
  txHash: string;
  outputIndex: number;
  role: "VAULT_UTXO" | "ESCROW_UTXO" | "FUNDING_UTXO" | "SEED_UTXO";
  lovelace: DecimalString;
}

export interface TxOutputSummary {
  address: string;
  role:
    | "VAULT_CONTINUATION"
    | "ESCROW_OPEN"
    | "IMMUTABLE_PAYOUT"
    | "CHANGE";
  lovelace: DecimalString;
  assetsSummary: string;
  inlineDatumHash?: string;
}

export interface PreparedTransactionReview {
  uiAction: MandateUiAction;
  onChainAction: VaultActionType;
  environment: TargetChainEnvironment;
  status: "PREPARED_CBOR" | "UNAVAILABLE" | "BLOCKED";
  statusCode:
    | "OK_YACI_UNSIGNED_CBOR"
    | "VAULT_DEPLOYMENT_UNAVAILABLE"
    | "YACI_DEVNET_UNAVAILABLE"
    | "GATE_BLOCKED";
  reason: string;
  /** Explicitly identifies Yaci test escrow adapter — NEVER Minswap V2. */
  escrowAdapterKind: EscrowAdapterKind | null;
  escrowDisclaimer: string | null;
  /** Canonical unsigned Cardano Tx CBOR hex — ONLY populated when real inputs + verified deployment exist. */
  unsignedCborHex: string | null;
  inputs: TxInputSummary[];
  referenceInputs: OutputReference[];
  outputs: TxOutputSummary[];
  estimatedFeeLovelace: DecimalString | null;
  collateralRequired: boolean;
  payoutAddress: string | null;
  scriptHash: string | null;
  threadNftUnit: string | null;
  orderMarkerUnit: string | null;
  nextNonce: number | null;
  nextPolicyVersion: number | null;
  escrowDatumPreview: EscrowDatum | null;
  blockReasons: TxBlockReason[];
  /** Unconditionally false on Preprod & Mainnet. */
  canSign: boolean;
  /** Unconditionally false on Preprod & Mainnet. */
  canSubmit: boolean;
}

export interface PrepareVaultTxInput {
  uiAction: MandateUiAction;
  environment: TargetChainEnvironment;
  walletConnected: boolean;
  networkStatus:
    | "DISCONNECTED"
    | "MAINNET_BLOCKED"
    | "PREPROD_VERIFIED"
    | "TESTNET_UNVERIFIED"
    | "PROVIDER_UNAVAILABLE";
  /** Verified script hashes from compiled CIP-57 blueprint / deployment manifest. Null when unavailable. */
  verifiedDeployment: {
    abiVersion: 3;
    vaultScriptHash: string;
    vaultScriptAddress: string;
    escrowScriptHash: string;
    escrowScriptAddress: string;
    vaultReferenceScriptRef?: OutputReference;
  } | null;
  /** True ONLY when connected to an isolated local Yaci DevKit with ephemeral test wallet. */
  isIsolatedYaciTestWallet?: boolean;
  nowMs: number;
  vaultDatum?: VaultDatum;
  vaultIdentity?: {
    threadNftPolicy: string;
    threadNftName: string;
    vaultRef: OutputReference;
    vaultLovelace: DecimalString;
  };
  fundingUtxo?: {
    txHash: string;
    outputIndex: number;
    addressBech32: string;
    lovelace: DecimalString;
  };
  ownerAuthorized?: boolean;
  depositLovelace?: DecimalString;
  authenticatedOracle?: {
    feedAuthenticated: boolean;
    updaterHash: string;
    oracleRef: OutputReference;
    observedAtMs: number;
    numerator: bigint;
    denominator: bigint;
    sequence: number;
  };
  proposalIntent?: RebalanceIntent;
  observationCount?: number;
  offeredInventoryLovelace?: bigint;
  escrowRef?: OutputReference;
  /** For SettleRebalance / CancelRebalance: explicit settlement ask atoms delivered to vault. */
  settlementAskAtoms?: DecimalString;
}
