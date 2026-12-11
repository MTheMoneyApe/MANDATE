/**
 * M05-C Smart Vault Transaction Preparation Engine.
 *
 * Covers all 11 vault & escrow actions:
 * - Admin / Lifecycle: CreateVault, Deposit, RegisterAgent, RotateAgent,
 *   UpdatePolicy, RevokeAgent, EmergencyWithdraw, CloseVault
 * - Delegated Escrow (M02-D): SubmitRebalance, SettleRebalance, CancelRebalance
 *
 * Security & Architecture Invariants:
 * 1. Reuses verified M01/M02-C/M02-D validators (`evaluateTxCapabilities`,
 *    `deriveOrderMarkerName`, `hashVaultDatumV3`, `hashEscrowDatum`) — never
 *    duplicates on-chain financial rules.
 * 2. When verified deployment artifacts (`verifiedDeployment`) are absent,
 *    explicitly returns `status: "UNAVAILABLE"` (`VAULT_DEPLOYMENT_UNAVAILABLE`)
 *    and NEVER invents script hashes, addresses, or CBOR.
 * 3. `canSign` and `canSubmit` are UNCONDITIONALLY `false` on Preprod & Mainnet.
 *    Isolated Yaci DevKit test-wallet preparation produces real unsigned Cardano
 *    Transaction CBOR via `@meshsdk/core-cst` (`Serialization.Transaction`).
 * 4. Explicitly labels M02-D escrow as `YACI_TEST_ESCROW` — NEVER Minswap V2.
 */

import { Address, Serialization, TransactionId } from "@meshsdk/core-cst";
import {
  deriveOrderMarkerName,
  hashEscrowDatum,
  hashVaultDatumV3,
} from "@/lib/domain/abi-v3";
import { evaluateTxCapabilities, type TxBlockReason } from "@/lib/domain/tx-gate";
import { M02_D_ESCROW_READINESS, type EscrowDatum } from "@/lib/types/escrow";
import type { VaultActionType, VaultDatum } from "@/lib/types/m01";
import type {
  MandateUiAction,
  MeshBuilderContractRef,
  PreparedTransactionReview,
  PrepareVaultTxInput,
  TargetChainEnvironment,
  TxFeeSummary,
  TxInputSummary,
  TxOutputSummary,
  TxReferenceInputSummary,
  VerifiedArtifactsSummary,
} from "./types";

const ESCROW_ACTIONS: ReadonlySet<MandateUiAction> = new Set([
  "SubmitRebalance",
  "SettleRebalance",
  "CancelRebalance",
]);

/**
 * Yaci DevKit indicative fee estimate ONLY.
 * NEVER presented as a real Preprod or Mainnet fee (Preprod returns
 * `FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL` and `estimatedFeeLovelace: null`).
 */
const YACI_INDICATIVE_FEE_LOVELACE = "450000";

function buildFeeSummary(
  environment: TargetChainEnvironment,
  hasPreparedCbor: boolean
): TxFeeSummary {
  if (environment === "preprod") {
    return {
      status: "FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL",
      lovelace: null,
      source: "preprod-eval-required",
      disclaimer:
        "FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL: Real Preprod fee requires live Preprod protocol-parameter & ExUnits evaluation. Yaci-observed fees are never presented as Preprod costs.",
    };
  }
  if (environment === "yaci-devnet" && hasPreparedCbor) {
    return {
      status: "YACI_INDICATIVE_ESTIMATE",
      lovelace: YACI_INDICATIVE_FEE_LOVELACE,
      source: "yaci-devnet-indicative",
      disclaimer:
        "Yaci DevKit indicative estimate only — NOT a real Preprod/Mainnet fee evaluation.",
    };
  }
  return {
    status: "UNAVAILABLE",
    lovelace: null,
    source: "unavailable",
    disclaimer:
      "Fee unavailable without a prepared transaction and target-network ExUnits evaluation.",
  };
}

function buildVerifiedArtifacts(
  input: PrepareVaultTxInput,
  blueprintVerified: boolean
): VerifiedArtifactsSummary {
  const deployment = input.verifiedDeployment;
  const referenceScriptRef = deployment?.vaultReferenceScriptRef ?? null;
  const referenceScriptStatus =
    blueprintVerified && deployment
      ? referenceScriptRef
        ? "REFERENCE_SCRIPT_UTXO"
        : "ATTACHED_BYTECODE"
      : "UNAVAILABLE";

  return {
    abiVersion: 3,
    vaultBytecodePreserved: blueprintVerified && deployment?.abiVersion === 3,
    blueprintSha256: input.blueprintSha256 ?? null,
    scriptHash: deployment?.vaultScriptHash ?? null,
    referenceScriptStatus,
    referenceScriptRef,
  };
}

export function getMeshBuilderContract(
  uiAction: MandateUiAction
): MeshBuilderContractRef {
  switch (uiAction) {
    case "CreateVault":
      return {
        module: "off-chain/src/vault/builders.ts",
        method: "VaultBuilders.create",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "Deposit":
      return {
        module: "off-chain/src/vault/builders.ts",
        method: "VaultBuilders.deposit",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "CloseVault":
      return {
        module: "off-chain/src/vault/builders.ts",
        method: "VaultBuilders.close",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "UpdatePolicy":
      return {
        module: "off-chain/src/vault/admin.ts",
        method: "VaultAdminBuilders.updatePolicy",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "RegisterAgent":
    case "RotateAgent":
      return {
        module: "off-chain/src/vault/admin.ts",
        method: "VaultAdminBuilders.setAgent",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "RevokeAgent":
      return {
        module: "off-chain/src/vault/admin.ts",
        method: "VaultAdminBuilders.revokeAgent",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "EmergencyWithdraw":
      return {
        module: "off-chain/src/vault/admin.ts",
        method: "VaultAdminBuilders.emergencyWithdraw",
        blueprintValidator: "vault.vault.mint",
        supportsReferenceScript: true,
        referenceScriptHelper: "vaultScriptSource(deployment, reference)",
      };
    case "SubmitRebalance":
      return {
        module: "off-chain/src/vault/lifecycle.ts",
        method: "VaultLifecycleBuilders.submit",
        blueprintValidator: "test_escrow.test_escrow.mint",
        supportsReferenceScript: false,
        referenceScriptHelper: null,
      };
    case "SettleRebalance":
      return {
        module: "off-chain/src/vault/lifecycle.ts",
        method: "VaultLifecycleBuilders.settleSimulated",
        blueprintValidator: "test_escrow.test_escrow.mint",
        supportsReferenceScript: false,
        referenceScriptHelper: null,
      };
    case "CancelRebalance":
      return {
        module: "off-chain/src/vault/lifecycle.ts",
        method: "VaultLifecycleBuilders.cancel",
        blueprintValidator: "test_escrow.test_escrow.mint",
        supportsReferenceScript: false,
        referenceScriptHelper: null,
      };
  }
}

export function mapUiActionToOnChainAction(
  uiAction: MandateUiAction
): VaultActionType {
  if (uiAction === "RegisterAgent" || uiAction === "RotateAgent") {
    return "UpdatePolicy";
  }
  return uiAction;
}

function buildUnsignedCardanoTxCbor(params: {
  inputs: TxInputSummary[];
  outputs: TxOutputSummary[];
  feeLovelace: bigint;
}): string {
  const txInputs = params.inputs.map(
    (inp) =>
      new Serialization.TransactionInput(
        TransactionId(inp.txHash),
        BigInt(inp.outputIndex)
      )
  );
  const inputSet = Serialization.CborSet.fromCore(
    txInputs.map((i) => i.toCore()),
    Serialization.TransactionInput.fromCore
  );

  const txOutputs = params.outputs.map(
    (out) =>
      new Serialization.TransactionOutput(
        Address.fromBech32(out.address),
        new Serialization.Value(BigInt(out.lovelace))
      )
  );

  const body = new Serialization.TransactionBody(
    inputSet,
    txOutputs,
    params.feeLovelace
  );
  const witnessSet = new Serialization.TransactionWitnessSet();
  const tx = new Serialization.Transaction(body, witnessSet);
  return String(tx.toCbor());
}

/**
 * Prepares a fail-closed Transaction Review for any of the 11 MANDATE actions.
 */
export function prepareVaultTransaction(
  input: PrepareVaultTxInput
): PreparedTransactionReview {
  const onChainAction = mapUiActionToOnChainAction(input.uiAction);
  const isEscrowAction = ESCROW_ACTIONS.has(input.uiAction);
  const meshBuilderContract = getMeshBuilderContract(input.uiAction);
  const dexAdapterLabel = isEscrowAction ? ("SIMULATED DEX" as const) : null;
  // Default to true only when caller provides a verifiedDeployment without explicitly marking blueprintVerified=false
  const blueprintVerified =
    input.blueprintVerified !== undefined
      ? input.blueprintVerified
      : input.verifiedDeployment !== null;

  // Signing & submission are UNCONDITIONALLY disabled on Preprod and Mainnet (blocked until M06-C)
  const isPreprodOrMainnet =
    input.environment === "preprod" || input.environment === "mainnet";
  const verifiedArtifacts = buildVerifiedArtifacts(input, blueprintVerified);

  // 1. Fail-closed if compiled CIP-57 blueprint or verified deployment artifact is missing (never invent hashes/addresses/CBOR)
  if (!blueprintVerified || !input.verifiedDeployment) {
    const isBlueprintMissing = input.blueprintVerified === false;
    const feeSummary = buildFeeSummary(input.environment, false);
    return {
      uiAction: input.uiAction,
      onChainAction,
      environment: input.environment,
      status: "UNAVAILABLE",
      statusCode: isBlueprintMissing
        ? "BLUEPRINT_UNAVAILABLE"
        : "VAULT_DEPLOYMENT_UNAVAILABLE",
      reason: isBlueprintMissing
        ? "BLUEPRINT_UNAVAILABLE: Compiled CIP-57 blueprint (blueprint/plutus.json) is absent. No fixture CBOR is presented as an executable transaction."
        : input.environment === "yaci-devnet"
          ? "YACI_DEVNET_UNAVAILABLE: No compiled CIP-57 blueprint / Yaci devnet deployment artifact loaded."
          : "VAULT_DEPLOYMENT_UNAVAILABLE: No verified ABI v3 / M02-D contracts are deployed on Preprod or Mainnet (blocked until M06-C).",
      meshBuilderContract,
      blueprintVerified: false,
      verifiedArtifacts: {
        ...verifiedArtifacts,
        vaultBytecodePreserved: false,
        referenceScriptStatus: "UNAVAILABLE",
      },
      escrowAdapterKind: isEscrowAction ? M02_D_ESCROW_READINESS.adapterKind : null,
      dexAdapterLabel,
      escrowDisclaimer: isEscrowAction ? M02_D_ESCROW_READINESS.reason : null,
      unsignedCborHex: null,
      inputs: [],
      referenceInputs: [],
      referenceInputDetails: [],
      outputs: [],
      estimatedFeeLovelace: null,
      feeSummary,
      collateralRequired: onChainAction !== "CreateVault",
      payoutAddress: input.vaultDatum?.payout ?? null,
      scriptHash: null,
      threadNftUnit: input.vaultIdentity
        ? `${input.vaultIdentity.threadNftPolicy}${input.vaultIdentity.threadNftName}`
        : null,
      orderMarkerUnit: null,
      nextNonce: input.vaultDatum ? input.vaultDatum.nonce + 1 : null,
      nextPolicyVersion: input.vaultDatum ? input.vaultDatum.policy_version : null,
      escrowDatumPreview: null,
      blockReasons: [
        {
          code: "VAULT_DEPLOYMENT_UNAVAILABLE",
          severity: "critical",
          message: isBlueprintMissing
            ? "Compiled CIP-57 blueprint (blueprint/plutus.json) is absent. No script hashes or fixture CBOR were fabricated."
            : "Verified CIP-57 blueprint / deployment artifact is absent. No script hashes or CBOR were fabricated.",
        },
      ],
      canSign: false,
      canSubmit: false,
    };
  }

  // 2. Run fail-closed M01/M02-C/M02-D capability gate
  const gate = evaluateTxCapabilities({
    action: onChainAction,
    walletConnected: input.walletConnected,
    networkStatus:
      input.environment === "yaci-devnet" && input.isIsolatedYaciTestWallet
        ? "PREPROD_VERIFIED"
        : input.networkStatus,
    deploymentVerified: true,
    abiVersion: input.verifiedDeployment.abiVersion,
    nowMs: input.nowMs,
    vaultDatum: input.vaultDatum,
    vaultIdentity: input.vaultIdentity
      ? {
          threadNftPolicy: input.vaultIdentity.threadNftPolicy,
          threadNftName: input.vaultIdentity.threadNftName,
          vaultRef: input.vaultIdentity.vaultRef,
        }
      : undefined,
    ownerAuthorized: input.ownerAuthorized,
    authenticatedOracle: input.authenticatedOracle
      ? {
          feedAuthenticated: input.authenticatedOracle.feedAuthenticated,
          updaterHash: input.authenticatedOracle.updaterHash,
          observedAtMs: input.authenticatedOracle.observedAtMs,
          numerator: input.authenticatedOracle.numerator,
          denominator: input.authenticatedOracle.denominator,
          sequence: input.authenticatedOracle.sequence,
        }
      : undefined,
    proposalIntent: input.proposalIntent,
    observationCount: input.observationCount,
    offeredInventoryLovelace: input.offeredInventoryLovelace,
  });

  const extraReasons: TxBlockReason[] = [...gate.prepareBlockReasons];

  // Additional M02-D SettleRebalance / CancelRebalance invariants
  if (input.uiAction === "SettleRebalance" || input.uiAction === "CancelRebalance") {
    if (!input.vaultDatum || input.vaultDatum.status.tag !== "PendingRebalance") {
      extraReasons.push({
        code: "PENDING_REBALANCE_LOCK",
        severity: "critical",
        message: `${input.uiAction} requires vault status to be PendingRebalance with an active escrow order.`,
      });
    } else {
      const order = input.vaultDatum.status.order;
      if (input.uiAction === "SettleRebalance" && input.nowMs >= order.expires_at_ms) {
        extraReasons.push({
          code: "PROPOSAL_EXPIRED",
          severity: "critical",
          message:
            "SettleRebalance is blocked after escrow order deadline (expires_at_ms); only CancelRebalance refund is allowed.",
        });
      }
      if (
        input.uiAction === "SettleRebalance" &&
        input.settlementAskAtoms !== undefined &&
        BigInt(input.settlementAskAtoms) < BigInt(order.min_out_atoms)
      ) {
        extraReasons.push({
          code: "SLIPPAGE_THRESHOLD_BREACH",
          severity: "critical",
          message: `Settlement net ask (${input.settlementAskAtoms}) is below escrow min_out_atoms (${order.min_out_atoms}).`,
        });
      }
      if (
        input.uiAction === "CancelRebalance" &&
        input.nowMs < order.expires_at_ms &&
        input.ownerAuthorized !== true
      ) {
        extraReasons.push({
          code: "OWNER_AUTHORIZATION_REQUIRED",
          severity: "critical",
          message:
            "CancelRebalance before escrow order deadline requires owner signature (anyone may cancel only after expires_at_ms).",
        });
      }
    }

    if (!input.escrowRef) {
      extraReasons.push({
        code: "VAULT_IDENTITY_MISSING",
        severity: "critical",
        message: `${input.uiAction} requires the exact active escrow UTxO reference (escrowRef).`,
      });
    }
  }

  if (input.environment === "mainnet") {
    extraReasons.push({
      code: "MAINNET_BLOCKED",
      severity: "critical",
      message: "Mainnet is unconditionally blocked until M06-C.",
    });
  }

  const threadNftUnit = input.vaultIdentity
    ? `${input.vaultIdentity.threadNftPolicy}${input.vaultIdentity.threadNftName}`
    : null;

  if (extraReasons.length > 0) {
    const feeSummary = buildFeeSummary(input.environment, false);
    return {
      uiAction: input.uiAction,
      onChainAction,
      environment: input.environment,
      status: "BLOCKED",
      statusCode: "GATE_BLOCKED",
      reason: `Transaction preparation blocked fail-closed (${extraReasons.length} guardrail violation(s)).`,
      meshBuilderContract,
      blueprintVerified,
      verifiedArtifacts,
      escrowAdapterKind: isEscrowAction ? M02_D_ESCROW_READINESS.adapterKind : null,
      dexAdapterLabel,
      escrowDisclaimer: isEscrowAction ? M02_D_ESCROW_READINESS.reason : null,
      unsignedCborHex: null,
      inputs: [],
      referenceInputs: [],
      referenceInputDetails: [],
      outputs: [],
      estimatedFeeLovelace: null,
      feeSummary,
      collateralRequired: onChainAction !== "CreateVault",
      payoutAddress: input.vaultDatum?.payout ?? null,
      scriptHash: input.verifiedDeployment.vaultScriptHash,
      threadNftUnit,
      orderMarkerUnit: null,
      nextNonce: input.vaultDatum ? input.vaultDatum.nonce + 1 : 0,
      nextPolicyVersion: input.vaultDatum ? input.vaultDatum.policy_version : 0,
      escrowDatumPreview: null,
      blockReasons: extraReasons,
      canSign: false,
      canSubmit: false,
    };
  }

  // 3. Assemble verified inputs, outputs, reference inputs (M06-B Vault Reference Script UTxO + Oracle), and M02-D EscrowDatum
  const inputs: TxInputSummary[] = [];
  const outputs: TxOutputSummary[] = [];
  const referenceInputs: { transaction_id: string; output_index: number }[] = [];
  const referenceInputDetails: TxReferenceInputSummary[] = [];

  if (input.verifiedDeployment.vaultReferenceScriptRef) {
    referenceInputs.push(input.verifiedDeployment.vaultReferenceScriptRef);
    referenceInputDetails.push({
      txHash: input.verifiedDeployment.vaultReferenceScriptRef.transaction_id,
      outputIndex: input.verifiedDeployment.vaultReferenceScriptRef.output_index,
      role: "VAULT_REFERENCE_SCRIPT",
      label: "Vault Reference Script UTxO (M06-B · ABI v3)",
    });
  }
  if (input.authenticatedOracle?.oracleRef && input.uiAction === "SubmitRebalance") {
    referenceInputs.push(input.authenticatedOracle.oracleRef);
    referenceInputDetails.push({
      txHash: input.authenticatedOracle.oracleRef.transaction_id,
      outputIndex: input.authenticatedOracle.oracleRef.output_index,
      role: "ORACLE_REFERENCE_INPUT",
      label: "Authenticated Oracle Reference Input",
    });
  }

  if (input.vaultIdentity) {
    inputs.push({
      txHash: input.vaultIdentity.vaultRef.transaction_id,
      outputIndex: input.vaultIdentity.vaultRef.output_index,
      role: "VAULT_UTXO",
      lovelace: input.vaultIdentity.vaultLovelace,
    });
  }

  if (input.escrowRef && input.vaultDatum?.status.tag === "PendingRebalance") {
    const order = input.vaultDatum.status.order;
    const escrowLovelace = (
      BigInt(order.offered_atoms) +
      BigInt(order.order_deposit_lovelace) +
      BigInt(order.batcher_fee_lovelace)
    ).toString();
    inputs.push({
      txHash: input.escrowRef.transaction_id,
      outputIndex: input.escrowRef.output_index,
      role: "ESCROW_UTXO",
      lovelace: escrowLovelace,
    });
  }

  if (input.fundingUtxo) {
    inputs.push({
      txHash: input.fundingUtxo.txHash,
      outputIndex: input.fundingUtxo.outputIndex,
      role: onChainAction === "CreateVault" ? "SEED_UTXO" : "FUNDING_UTXO",
      lovelace: input.fundingUtxo.lovelace,
    });
  }

  const nextNonce = input.vaultDatum ? input.vaultDatum.nonce + 1 : 0;
  const bumpsPolicyVersion =
    onChainAction === "UpdatePolicy" ||
    onChainAction === "RevokeAgent" ||
    onChainAction === "EmergencyWithdraw";
  const nextPolicyVersion = input.vaultDatum
    ? input.vaultDatum.policy_version + (bumpsPolicyVersion ? 1 : 0)
    : 0;

  let orderMarkerUnit: string | null = null;
  let escrowDatumPreview: EscrowDatum | null = null;

  if (
    input.uiAction === "SubmitRebalance" &&
    input.vaultDatum &&
    input.vaultIdentity &&
    input.proposalIntent
  ) {
    const markerName = deriveOrderMarkerName(
      input.vaultIdentity.vaultRef,
      input.vaultDatum.nonce
    );
    orderMarkerUnit = `${input.verifiedDeployment.escrowScriptHash}${markerName}`;

    const pendingOrder = {
      marker_name: markerName,
      submitted_nonce: input.vaultDatum.nonce,
      offered_atoms: input.proposalIntent.offered_atoms,
      min_out_atoms: input.proposalIntent.min_out_atoms,
      oracle_sequence: input.proposalIntent.oracle_sequence,
      expires_at_ms: input.proposalIntent.order_expires_at_ms,
      batcher_fee_lovelace: input.vaultDatum.policy.max_batcher_fee_lovelace,
      order_deposit_lovelace: input.vaultDatum.policy.max_order_deposit_lovelace,
    };

    escrowDatumPreview = {
      source: input.vaultIdentity.vaultRef,
      vault_policy: input.vaultIdentity.threadNftPolicy,
      thread_name: input.vaultIdentity.threadNftName,
      policy_version: input.vaultDatum.policy_version,
      receiver: input.verifiedDeployment.vaultScriptAddress,
      canceller: input.vaultDatum.owner,
      offer: input.proposalIntent.offer,
      ask: input.proposalIntent.ask,
      order: pendingOrder,
    };

    const nextVaultDatum: VaultDatum = {
      ...input.vaultDatum,
      nonce: nextNonce,
      trades_used: input.vaultDatum.trades_used + 1,
      lovelace_used: (
        BigInt(input.vaultDatum.lovelace_used) +
        BigInt(input.proposalIntent.offered_atoms)
      ).toString(),
      status: { tag: "PendingRebalance", order: pendingOrder },
      last_execution_end_ms: input.proposalIntent.expires_at_ms,
    };

    const escrowLovelace = (
      BigInt(pendingOrder.offered_atoms) +
      BigInt(pendingOrder.order_deposit_lovelace) +
      BigInt(pendingOrder.batcher_fee_lovelace)
    ).toString();
    const vaultRemainLovelace = (
      BigInt(input.vaultIdentity.vaultLovelace) - BigInt(escrowLovelace)
    ).toString();

    outputs.push({
      address: input.verifiedDeployment.vaultScriptAddress,
      role: "VAULT_CONTINUATION",
      lovelace: vaultRemainLovelace,
      assetsSummary: `Thread NFT + remaining free vault capital (PendingRebalance)`,
      inlineDatumHash: hashVaultDatumV3(nextVaultDatum),
    });

    outputs.push({
      address: input.verifiedDeployment.escrowScriptAddress,
      role: "ESCROW_OPEN",
      lovelace: escrowLovelace,
      assetsSummary: `Order Marker + ${pendingOrder.offered_atoms} offered atoms + deposit + batcher fee`,
      inlineDatumHash: hashEscrowDatum(escrowDatumPreview),
    });
  } else if (onChainAction === "CloseVault" && input.vaultDatum && input.vaultIdentity) {
    outputs.push({
      address: input.vaultDatum.payout,
      role: "IMMUTABLE_PAYOUT",
      lovelace: input.vaultIdentity.vaultLovelace,
      assetsSummary: "All vault assets returned to immutable payout (Thread NFT burned)",
    });
  } else if (input.vaultDatum && input.vaultIdentity) {
    const nextLovelace =
      onChainAction === "Deposit" && input.depositLovelace
        ? (
            BigInt(input.vaultIdentity.vaultLovelace) +
            BigInt(input.depositLovelace)
          ).toString()
        : input.vaultIdentity.vaultLovelace;

    outputs.push({
      address: input.verifiedDeployment.vaultScriptAddress,
      role: "VAULT_CONTINUATION",
      lovelace: nextLovelace,
      assetsSummary: `Thread NFT preserved · ${input.uiAction}`,
      inlineDatumHash: hashVaultDatumV3({
        ...input.vaultDatum,
        nonce: nextNonce,
        policy_version: nextPolicyVersion,
        agent:
          onChainAction === "RevokeAgent" || onChainAction === "EmergencyWithdraw"
            ? null
            : input.vaultDatum.agent,
        status:
          input.uiAction === "SettleRebalance" ||
          input.uiAction === "CancelRebalance"
            ? { tag: "Idle" }
            : input.vaultDatum.status,
      }),
    });

    if (onChainAction === "EmergencyWithdraw") {
      outputs.push({
        address: input.vaultDatum.payout,
        role: "IMMUTABLE_PAYOUT",
        lovelace: input.vaultDatum.policy.min_vault_lovelace,
        assetsSummary:
          "Free vault capital swept to immutable payout (min-ADA & Thread NFT retained in vault)",
      });
    }
  } else if (onChainAction === "CreateVault" && input.fundingUtxo) {
    outputs.push({
      address: input.verifiedDeployment.vaultScriptAddress,
      role: "VAULT_CONTINUATION",
      lovelace: input.depositLovelace ?? "5000000",
      assetsSummary: "Thread NFT minted (+1) + initial vault deposit (ABI v3)",
    });
  }

  // Build real unsigned Cardano Transaction CBOR via @meshsdk/core-cst
  // On Preprod/Mainnet, never embed a hardcoded Yaci fee as a real fee estimate.
  const cborFeeLovelace =
    input.environment === "yaci-devnet"
      ? BigInt(YACI_INDICATIVE_FEE_LOVELACE)
      : 0n;
  let unsignedCborHex: string | null = null;
  if (inputs.length > 0 && outputs.length > 0) {
    try {
      unsignedCborHex = buildUnsignedCardanoTxCbor({
        inputs,
        outputs,
        feeLovelace: cborFeeLovelace,
      });
    } catch {
      unsignedCborHex = null;
    }
  }

  const feeSummary = buildFeeSummary(
    input.environment,
    unsignedCborHex !== null
  );

  const allowYaciTestWalletSign =
    !isPreprodOrMainnet &&
    input.environment === "yaci-devnet" &&
    input.isIsolatedYaciTestWallet === true &&
    blueprintVerified &&
    unsignedCborHex !== null;

  return {
    uiAction: input.uiAction,
    onChainAction,
    environment: input.environment,
    status: unsignedCborHex ? "PREPARED_CBOR" : "UNAVAILABLE",
    statusCode: unsignedCborHex
      ? "OK_YACI_UNSIGNED_CBOR"
      : "YACI_DEVNET_UNAVAILABLE",
    reason: unsignedCborHex
      ? isPreprodOrMainnet
        ? `Unsigned CBOR prepared for review only; signing and submission are unconditionally disabled on ${input.environment} (blocked until M06-C).`
        : "Unsigned CBOR prepared for isolated Yaci DevKit test wallet."
      : "Required UTxO inputs/outputs unavailable to assemble unsigned CBOR.",
    meshBuilderContract,
    blueprintVerified,
    verifiedArtifacts,
    escrowAdapterKind: isEscrowAction ? M02_D_ESCROW_READINESS.adapterKind : null,
    dexAdapterLabel,
    escrowDisclaimer: isEscrowAction ? M02_D_ESCROW_READINESS.reason : null,
    unsignedCborHex,
    inputs,
    referenceInputs,
    referenceInputDetails,
    outputs,
    estimatedFeeLovelace: feeSummary.lovelace,
    feeSummary,
    collateralRequired: onChainAction !== "CreateVault",
    payoutAddress: input.vaultDatum?.payout ?? null,
    scriptHash: input.verifiedDeployment.vaultScriptHash,
    threadNftUnit,
    orderMarkerUnit,
    nextNonce,
    nextPolicyVersion,
    escrowDatumPreview,
    blockReasons: [],
    canSign: allowYaciTestWalletSign,
    canSubmit: allowYaciTestWalletSign,
  };
}
