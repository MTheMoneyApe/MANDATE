import { NextResponse } from "next/server";
import { loadCompiledBlueprint } from "@/lib/transactions/blueprint";
import { prepareVaultTransaction } from "@/lib/transactions/prepare";
import type {
  MandateUiAction,
  TargetChainEnvironment,
} from "@/lib/transactions/types";
import type { VaultDatum } from "@/lib/types/m01";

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

/**
 * Server-side Transaction Preparation endpoint (M05-C).
 *
 * Reads verified deployment artifacts exclusively from server environment
 * (`MANDATE_PREPROD_DEPLOYMENT_JSON` or `MANDATE_YACI_DEPLOYMENT_JSON`).
 * When artifacts are absent, explicitly returns `status: "UNAVAILABLE"`
 * (`VAULT_DEPLOYMENT_UNAVAILABLE`) and NEVER fabricates script hashes or CBOR.
 * Signing and submission remain unconditionally disabled on Preprod/Mainnet.
 */
export async function POST(request: Request) {
  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_PREPARE_BODY_BYTES) {
    return NextResponse.json(
      {
        status: "BLOCKED",
        statusCode: "GATE_BLOCKED",
        reason: `Prepare request exceeds ${MAX_PREPARE_BODY_BYTES} byte limit.`,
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
      },
      { status: 400 }
    );
  }

  // Verify compiled CIP-57 blueprint (`blueprint/plutus.json`) on disk; degrade gracefully if absent
  const blueprint = loadCompiledBlueprint();

  // Load verified deployment manifest from server env only (never trust client hashes)
  const rawManifest =
    environment === "yaci-devnet"
      ? process.env.MANDATE_YACI_DEPLOYMENT_JSON?.trim()
      : process.env.MANDATE_PREPROD_DEPLOYMENT_JSON?.trim();

  let verifiedDeployment: {
    abiVersion: 3;
    vaultScriptHash: string;
    vaultScriptAddress: string;
    escrowScriptHash: string;
    escrowScriptAddress: string;
    vaultReferenceScriptRef?: { transaction_id: string; output_index: number };
  } | null = null;

  if (rawManifest && blueprint.available) {
    try {
      const m = JSON.parse(rawManifest) as Record<string, unknown>;
      if (
        m.abiVersion === 3 &&
        typeof m.vaultScriptHash === "string" &&
        typeof m.vaultScriptAddress === "string" &&
        typeof m.escrowScriptHash === "string" &&
        typeof m.escrowScriptAddress === "string"
      ) {
        const refCandidate = m.vaultReferenceScriptRef as
          | Record<string, unknown>
          | undefined;
        const vaultReferenceScriptRef =
          refCandidate &&
          typeof refCandidate.transaction_id === "string" &&
          typeof refCandidate.output_index === "number"
            ? {
                transaction_id: refCandidate.transaction_id,
                output_index: refCandidate.output_index,
              }
            : undefined;
        verifiedDeployment = {
          abiVersion: 3,
          vaultScriptHash: m.vaultScriptHash,
          vaultScriptAddress: m.vaultScriptAddress,
          escrowScriptHash: m.escrowScriptHash,
          escrowScriptAddress: m.escrowScriptAddress,
          vaultReferenceScriptRef,
        };
      }
    } catch {
      verifiedDeployment = null;
    }
  }

  const review = prepareVaultTransaction({
    uiAction,
    environment,
    walletConnected: body.walletConnected === true,
    networkStatus:
      (body.networkStatus as
        | "DISCONNECTED"
        | "MAINNET_BLOCKED"
        | "PREPROD_VERIFIED"
        | "TESTNET_UNVERIFIED"
        | "PROVIDER_UNAVAILABLE") ?? "DISCONNECTED",
    verifiedDeployment,
    blueprintVerified: blueprint.available,
    blueprintSha256: blueprint.blueprintSha256,
    isIsolatedYaciTestWallet:
      environment === "yaci-devnet" && body.isIsolatedYaciTestWallet === true,
    nowMs: Date.now(),
    vaultDatum: body.vaultDatum as VaultDatum | undefined,
    ownerAuthorized: false,
  });

  return NextResponse.json(review);
}
