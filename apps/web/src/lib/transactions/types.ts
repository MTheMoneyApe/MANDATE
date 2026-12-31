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

export interface MeshBuilderContractRef {
  module:
    | "off-chain/src/vault/builders.ts"
    | "off-chain/src/vault/admin.ts"
    | "off-chain/src/vault/lifecycle.ts";
  method: string;
  blueprintValidator: "vault.vault.mint" | "test_escrow.test_escrow.mint";
}

export interface PreparedTransactionReview {
  uiAction: MandateUiAction;
  onChainAction: VaultActionType;
  environment: TargetChainEnvironment;
  status: "REVIEW_ONLY" | "PREPARED_CBOR" | "UNAVAILABLE" | "BLOCKED";
  statusCode:
    | "LIVE_BUILDER_REQUIRED"
    | "OK_YACI_UNSIGNED_CBOR"
    | "OK_PREPROD_UNSIGNED_CBOR"
    | "BLUEPRINT_UNAVAILABLE"
    | "VAULT_DEPLOYMENT_UNAVAILABLE"
    | "YACI_DEVNET_UNAVAILABLE"
    | "GATE_BLOCKED";
  reason: string;
  /** Exact off-chain MeshJS builder contract for this action. */
  meshBuilderContract: MeshBuilderContractRef;
  /** True ONLY when compiled CIP-57 blueprint (`blueprint/plutus.json`) is verified. */
  blueprintVerified: boolean;
  /** Explicitly identifies Yaci test escrow adapter — NEVER Minswap V2. */
  escrowAdapterKind: EscrowAdapterKind | null;
  /** Explicitly labels M03-A CPMM settlement adapter as SIMULATED DEX (Minswap V2 is NO-GO). */
  dexAdapterLabel: "SIMULATED DEX" | null;
  escrowDisclaimer: string | null;
  /** Canonical unsigned Cardano Tx CBOR hex — ONLY populated when real inputs + verified deployment + blueprint exist. */
  unsignedCborHex: string | null;
  blueprintSha256?: string | null;
  txHash?: string;
  executionUnits?: { memory: string; steps: string };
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
    abiVersion: 4;
    vaultScriptHash: string;
    vaultScriptAddress: string;
    escrowScriptHash: string;
    escrowScriptAddress: string;
    vaultReferenceScriptRef?: OutputReference;
  } | null;
  /** Whether the compiled CIP-57 blueprint (`blueprint/plutus.json`) is verified on disk. */
  blueprintVerified?: boolean;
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
