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

export interface TxReferenceInputSummary {
  txHash: string;
  outputIndex: number;
  role: "VAULT_REFERENCE_SCRIPT" | "ORACLE_REFERENCE_INPUT";
  label: string;
}

export type ReferenceScriptStatus =
  | "REFERENCE_SCRIPT_UTXO"
  | "ATTACHED_BYTECODE"
  | "UNAVAILABLE";

export type FeeEstimateStatus =
  | "YACI_INDICATIVE_ESTIMATE"
  | "FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL"
  | "UNAVAILABLE";

export interface TxFeeSummary {
  status: FeeEstimateStatus;
  lovelace: DecimalString | null;
  source: "yaci-devnet-indicative" | "preprod-eval-required" | "unavailable";
  disclaimer: string;
}

export interface VerifiedArtifactsSummary {
  abiVersion: 3;
  vaultBytecodePreserved: boolean;
  blueprintSha256: string | null;
  scriptHash: string | null;
  referenceScriptStatus: ReferenceScriptStatus;
  referenceScriptRef: OutputReference | null;
}

export interface MeshBuilderContractRef {
  module:
    | "off-chain/src/vault/builders.ts"
    | "off-chain/src/vault/admin.ts"
    | "off-chain/src/vault/lifecycle.ts";
  method: string;
  blueprintValidator: "vault.vault.mint" | "test_escrow.test_escrow.mint";
  /** True when the MeshJS builder accepts an optional M06-B Reference Script UTxO. */
  supportsReferenceScript: boolean;
  /** Helper used to resolve Reference Script UTxO vs attached bytecode. */
  referenceScriptHelper: string | null;
}

export interface PreparedTransactionReview {
  uiAction: MandateUiAction;
  onChainAction: VaultActionType;
  environment: TargetChainEnvironment;
  status: "PREPARED_CBOR" | "UNAVAILABLE" | "BLOCKED";
  statusCode:
    | "OK_YACI_UNSIGNED_CBOR"
    | "BLUEPRINT_UNAVAILABLE"
    | "VAULT_DEPLOYMENT_UNAVAILABLE"
    | "YACI_DEVNET_UNAVAILABLE"
    | "GATE_BLOCKED";
  reason: string;
  /** Exact off-chain MeshJS builder contract for this action (including M06-B Reference Scripts). */
  meshBuilderContract: MeshBuilderContractRef;
  /** True ONLY when compiled CIP-57 blueprint (`blueprint/plutus.json`) is verified. */
  blueprintVerified: boolean;
  /** Verified on-chain/off-chain artifact summary (ABI v3, blueprint SHA-256, script hash, reference script status). */
  verifiedArtifacts: VerifiedArtifactsSummary;
  /** Explicitly identifies Yaci test escrow adapter — NEVER Minswap V2. */
  escrowAdapterKind: EscrowAdapterKind | null;
  /** Explicitly labels M03-A CPMM settlement adapter as SIMULATED DEX (Minswap V2 is NO-GO). */
  dexAdapterLabel: "SIMULATED DEX" | null;
  escrowDisclaimer: string | null;
  /** Canonical unsigned Cardano Tx CBOR hex — ONLY populated when real inputs + verified deployment + blueprint exist. */
  unsignedCborHex: string | null;
  inputs: TxInputSummary[];
  referenceInputs: OutputReference[];
  /** Structured Reference Inputs breakdown (Vault Reference Script UTxO + Oracle Reference Input). */
  referenceInputDetails: TxReferenceInputSummary[];
  outputs: TxOutputSummary[];
  /** Null on Preprod/Mainnet (never hardcode Yaci-observed fees as real Preprod values). */
  estimatedFeeLovelace: DecimalString | null;
  /** Explicit fee provenance distinguishing Yaci indicative estimates from Preprod evaluation requirements. */
  feeSummary: TxFeeSummary;
  collateralRequired: boolean;
  payoutAddress: string | null;
  scriptHash: string | null;
  threadNftUnit: string | null;
  orderMarkerUnit: string | null;
  nextNonce: number | null;
  nextPolicyVersion: number | null;
  escrowDatumPreview: EscrowDatum | null;
  blockReasons: TxBlockReason[];
  /** Unconditionally false on Preprod & Mainnet (blocked until M06-C). */
  canSign: boolean;
  /** Unconditionally false on Preprod & Mainnet (blocked until M06-C). */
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
  /** Whether the compiled CIP-57 blueprint (`blueprint/plutus.json`) is verified on disk. */
  blueprintVerified?: boolean;
  /** SHA-256 hash of the verified CIP-57 blueprint (`blueprint/plutus.json`), if available. */
  blueprintSha256?: string | null;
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
