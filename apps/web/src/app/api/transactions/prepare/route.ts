import { NextResponse } from "next/server";
import { loadCompiledBlueprint } from "@/lib/transactions/blueprint";
import { bundledBlueprintSha256, prepareYaciVault } from "mandate-off-chain/yaci-prepare";
import {
  mapUiActionToOnChainAction,
  prepareVaultTransaction,
} from "@/lib/transactions/prepare";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { assertPreprodTransactionCbor } from "@/lib/wallet/cip30";
import type { NetworkVerificationStatus } from "@/lib/wallet/cip30";
import type { VerifiedDeploymentManifest } from "@/lib/domain/vault-validator";
import type {
  MandateUiAction,
  PreparedTransactionReview,
  TargetChainEnvironment,
} from "@/lib/transactions/types";
import type {
  MarketState,
  OrderCanceller,
  RebalanceIntent,
  VaultDatum,
} from "@/lib/types/m01";

const MAX_PREPARE_BODY_BYTES = 32_768;

const ALLOWED_ACTIONS = new Set<MandateUiAction>([
  "CreateVault",
  "Deposit",
  "RegisterAgent",
  "RotateAgent",
  "UpdatePolicy",
  "RevokeAgent",
  "EmergencyWithdraw",
  "CloseVault",
  "SubmitRebalance",
  "SettleRebalance",
  "CancelRebalance",
]);

const ALLOWED_ENVS = new Set<TargetChainEnvironment>([
  "yaci-devnet",
  "preprod",
  "mainnet",
]);

function parsePreprodDeploymentManifest(): VerifiedDeploymentManifest | null {
  const raw = process.env.MANDATE_PREPROD_DEPLOYMENT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as VerifiedDeploymentManifest;
    if (
      parsed.network !== "preprod" ||
      parsed.abiVersion !== 4 ||
      !parsed.vaultScriptAddress ||
      !parsed.threadNftPolicyId
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Prepare unsigned transactions:
 * - Mainnet: UNCONDITIONALLY rejected with HTTP 403.
 * - Preprod: Fail-closed unless `MANDATE_ENABLE_PREPROD_PREPARE === "1"` and all
 *   ABI v4 / PREPROD_VERIFIED gates pass.
 * - Yaci DevKit: Loopback isolated devnet when `MANDATE_ENABLE_YACI_PREPARE === "1"`.
 */
export async function POST(request: Request) {
  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_PREPARE_BODY_BYTES) {
    return NextResponse.json(
      {
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason: `Prepare request exceeds ${MAX_PREPARE_BODY_BYTES} byte limit.`,
        canSign: false,
        canSubmit: false,
      },
      { status: 413 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason: "Malformed JSON body in /api/transactions/prepare.",
        canSign: false,
        canSubmit: false,
      },
      { status: 400 }
    );
  }

  const uiAction = body.uiAction as MandateUiAction;
  const environment = (body.environment ?? "preprod") as TargetChainEnvironment;

  if (!ALLOWED_ACTIONS.has(uiAction)) {
    return NextResponse.json(
      {
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason: `Unsupported vault action: "${String(uiAction)}".`,
        canSign: false,
        canSubmit: false,
      },
      { status: 400 }
    );
  }

  if (!ALLOWED_ENVS.has(environment)) {
    return NextResponse.json(
      {
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason: `Unsupported environment: "${String(environment)}".`,
        canSign: false,
        canSubmit: false,
      },
      { status: 400 }
    );
  }

  // Unconditional Mainnet rejection (403) — impossible to bypass via any flag
  if (environment === "mainnet" || body.networkStatus === "MAINNET_BLOCKED") {
    return NextResponse.json(
      {
        uiAction,
        onChainAction: mapUiActionToOnChainAction(uiAction),
        environment,
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason:
          "MAINNET_BLOCKED: Mainnet transaction preparation, signing, and submission are unconditionally disabled.",
        unsignedCborHex: null,
        estimatedFeeLovelace: null,
        blockReasons: [
          {
            code: "MAINNET_BLOCKED",
            severity: "critical",
            message: "Mainnet (networkId=1) is unconditionally blocked.",
          },
        ],
        canSign: false,
        canSubmit: false,
      },
      { status: 403 }
    );
  }

  const blueprint = loadCompiledBlueprint();
  const unavailable = {
    ...prepareVaultTransaction({
      uiAction,
      environment,
      blueprintVerified: blueprint.available,
      walletConnected: false,
      networkStatus: "DISCONNECTED",
      verifiedDeployment: null,
      nowMs: Date.now(),
    }),
    blueprintSha256: blueprint.blueprintSha256,
  };

  // Preprod preparation path (gated behind MANDATE_ENABLE_PREPROD_PREPARE === "1")
  if (environment === "preprod") {
    if (process.env.MANDATE_ENABLE_PREPROD_PREPARE !== "1") {
      return NextResponse.json({
        ...unavailable,
        canSign: false,
        canSubmit: false,
      });
    }

    if (!blueprint.available) {
      return NextResponse.json({
        ...unavailable,
        canSign: false,
        canSubmit: false,
      });
    }

    const manifest = parsePreprodDeploymentManifest();
    if (!manifest) {
      return NextResponse.json({
        ...unavailable,
        status: "UNAVAILABLE",
        statusCode: "VAULT_DEPLOYMENT_UNAVAILABLE",
        reason:
          "VAULT_DEPLOYMENT_UNAVAILABLE: Valid Preprod ABI v4 MANDATE_PREPROD_DEPLOYMENT_JSON is required.",
        canSign: false,
        canSubmit: false,
      });
    }

    const nowMs = Date.now();
    const walletConnected = body.walletConnected === true;
    const networkStatus = (body.networkStatus ?? "DISCONNECTED") as NetworkVerificationStatus;
    const onChainAction = mapUiActionToOnChainAction(uiAction);
    const vaultDatum = body.vaultDatum as VaultDatum | undefined;
    const vaultIdentity = body.vaultIdentity as
      | {
          threadNftPolicy: string;
          threadNftName: string;
          vaultRef: { transaction_id: string; output_index: number };
          vaultLovelace: string;
        }
      | undefined;

    const gate = evaluateTxCapabilities({
      action: onChainAction,
      walletConnected,
      networkStatus,
      deploymentVerified: true,
      abiVersion: 4,
      nowMs,
      preprodSigningEnabled: true,
      vaultDatum,
      vaultIdentity: vaultIdentity
        ? {
            threadNftPolicy: vaultIdentity.threadNftPolicy,
            threadNftName: vaultIdentity.threadNftName,
            vaultRef: vaultIdentity.vaultRef,
          }
        : undefined,
      ownerAuthorized: body.ownerAuthorized === true,
      proposalIntent: body.proposalIntent as RebalanceIntent | undefined,
      observationCount:
        typeof body.observationCount === "number" ? body.observationCount : undefined,
      marketState: body.marketState as MarketState | undefined,
      orderCanceller: body.orderCanceller as OrderCanceller | undefined,
      protocolPaused:
        typeof body.protocolPaused === "boolean" ? body.protocolPaused : undefined,
    });

    const verifiedDeployment = {
      abiVersion: 4 as const,
      vaultScriptHash: blueprint.vaultValidator?.hash ?? manifest.threadNftPolicyId,
      vaultScriptAddress: manifest.vaultScriptAddress,
      escrowScriptHash:
        manifest.orderMarkerPolicyId ?? blueprint.escrowValidator?.hash ?? "",
      escrowScriptAddress: manifest.vaultScriptAddress,
    };

    const review = prepareVaultTransaction({
      uiAction,
      environment: "preprod",
      walletConnected,
      networkStatus,
      verifiedDeployment,
      blueprintVerified: true,
      nowMs,
      vaultDatum,
      vaultIdentity,
      ownerAuthorized: body.ownerAuthorized === true,
      proposalIntent: body.proposalIntent as RebalanceIntent | undefined,
      observationCount:
        typeof body.observationCount === "number" ? body.observationCount : undefined,
      depositLovelace:
        typeof body.depositLovelace === "string" ? body.depositLovelace : undefined,
    });

    if (review.status === "BLOCKED" || !gate.canPrepare || !gate.canSign || !gate.canSubmit) {
      return NextResponse.json({
        ...review,
        blueprintSha256: blueprint.blueprintSha256,
        blockReasons:
          review.blockReasons.length > 0
            ? review.blockReasons
            : gate.prepareBlockReasons,
        canSign: false,
        canSubmit: false,
      });
    }

    // Optional Preprod unsigned CBOR verification (if supplied by an upstream builder)
    let verifiedCborHex: string | null = null;
    const candidateCbor =
      typeof body.unsignedCborHex === "string" ? body.unsignedCborHex.trim() : "";
    if (candidateCbor.length > 0) {
      try {
        assertPreprodTransactionCbor(candidateCbor);
        verifiedCborHex = candidateCbor;
      } catch (err) {
        return NextResponse.json(
          {
            ...review,
            blueprintSha256: blueprint.blueprintSha256,
            status: "BLOCKED",
            statusCode: "GATE_BLOCKED",
            reason:
              err instanceof Error
                ? err.message
                : "Unsigned transaction CBOR failed Preprod network verification.",
            unsignedCborHex: null,
            canSign: false,
            canSubmit: false,
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      ...review,
      blueprintSha256: blueprint.blueprintSha256,
      status: verifiedCborHex ? "PREPARED_CBOR" : "REVIEW_ONLY",
      statusCode: verifiedCborHex
        ? "OK_PREPROD_UNSIGNED_CBOR"
        : "LIVE_BUILDER_REQUIRED",
      reason: verifiedCborHex
        ? "Preprod ABI v4 transaction verified and ready for CIP-30 Preprod signing."
        : "Preprod ABI v4 preconditions satisfied (MANDATE_ENABLE_PREPROD_PREPARE=1).",
      unsignedCborHex: verifiedCborHex,
      canSign: true,
      canSubmit: true,
    });
  }

  // Yaci DevKit preparation path
  if (
    !blueprint.available ||
    environment !== "yaci-devnet" ||
    process.env.MANDATE_ENABLE_YACI_PREPARE !== "1" ||
    !body.parameters
  ) {
    return NextResponse.json(unavailable);
  }

  if (blueprint.blueprintSha256 !== bundledBlueprintSha256) {
    return NextResponse.json({
      ...unavailable,
      reason: "Compiled blueprint differs from the builder bundle.",
    });
  }

  try {
    const { tx, deployment, adapter, payout } = await prepareYaciVault(
      uiAction,
      body.parameters
    );
    const review: PreparedTransactionReview = {
      ...unavailable,
      status: "PREPARED_CBOR",
      statusCode: "OK_YACI_UNSIGNED_CBOR",
      reason: "Unsigned transaction evaluated by the isolated Yaci node.",
      blueprintVerified: true,
      unsignedCborHex: tx.tx,
      estimatedFeeLovelace: tx.fee.toString(),
      collateralRequired: tx.redeemers.length > 0,
      payoutAddress: payout,
      scriptHash: deployment.policyId,
      threadNftUnit: deployment.unit,
      txHash: tx.txHash,
      executionUnits: {
        memory: tx.exUnits.mem.toString(),
        steps: tx.exUnits.steps.toString(),
      },
      inputs: tx.inputs.map(({ txHash, outputIndex, address, value }) => ({
        txHash,
        outputIndex,
        lovelace: (value.lovelace ?? 0n).toString(),
        role:
          address === deployment.address
            ? "VAULT_UTXO"
            : address === adapter.address
              ? "ESCROW_UTXO"
              : "FUNDING_UTXO",
      })),
      referenceInputs: tx.referenceInputs.map(({ txHash, outputIndex }) => ({
        transaction_id: txHash,
        output_index: outputIndex,
      })),
      outputs: tx.outputs.map(({ address, value }) => ({
        address,
        lovelace: (value.lovelace ?? 0n).toString(),
        role:
          address === deployment.address
            ? "VAULT_CONTINUATION"
            : address === adapter.address
              ? "ESCROW_OPEN"
              : address === payout
                ? "IMMUTABLE_PAYOUT"
                : "CHANGE",
        assetsSummary: Object.entries(value)
          .filter(([unit]) => unit !== "lovelace")
          .map(([unit, quantity]) => `${quantity} ${unit}`)
          .join(", "),
      })),
      blockReasons: [],
      canSign: true,
      canSubmit: true,
    };
    return NextResponse.json(review);
  } catch (error) {
    console.error(
      "Yaci transaction preparation rejected:",
      error instanceof Error ? error.message : "unknown failure"
    );
    return NextResponse.json(
      {
        ...unavailable,
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        blueprintVerified: true,
        reason: "The Yaci builder rejected the transaction or its live inputs.",
        blockReasons: [],
      },
      { status: 422 }
    );
  }
}
