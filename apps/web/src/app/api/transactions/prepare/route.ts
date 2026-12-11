import { NextResponse } from "next/server";
import { loadCompiledBlueprint } from "@/lib/transactions/blueprint";
import { bundledBlueprintSha256, prepareYaciVault } from "mandate-off-chain/yaci-prepare";
import { prepareVaultTransaction } from "@/lib/transactions/prepare";
import type {
  MandateUiAction,
  TargetChainEnvironment,
} from "@/lib/transactions/types";
import type { PreparedTransactionReview } from "@/lib/transactions/types";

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

/** Prepare unsigned transactions against the opted-in, loopback Yaci ledger. */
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

  const blueprint = loadCompiledBlueprint();
  const unavailable = { ...prepareVaultTransaction({
    uiAction, environment, blueprintVerified: blueprint.available,
    walletConnected: false, networkStatus: "DISCONNECTED",
    verifiedDeployment: null, nowMs: Date.now(),
  }), blueprintSha256: blueprint.blueprintSha256 };
  if (!blueprint.available || environment !== "yaci-devnet" ||
      process.env.MANDATE_ENABLE_YACI_PREPARE !== "1" || !body.parameters) {
    return NextResponse.json(unavailable);
  }

  if (blueprint.blueprintSha256 !== bundledBlueprintSha256) {
    return NextResponse.json({ ...unavailable, reason: "Compiled blueprint differs from the builder bundle." });
  }

  try {
    const { tx, deployment, adapter, payout } = await prepareYaciVault(uiAction, body.parameters);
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
      executionUnits: { memory: tx.exUnits.mem.toString(), steps: tx.exUnits.steps.toString() },
      inputs: tx.inputs.map(({ txHash, outputIndex, address, value }) => ({
        txHash, outputIndex, lovelace: (value.lovelace ?? 0n).toString(),
        role: address === deployment.address ? "VAULT_UTXO" : address === adapter.address
          ? "ESCROW_UTXO" : "FUNDING_UTXO",
      })),
      referenceInputs: tx.referenceInputs.map(({ txHash, outputIndex }) => ({
        transaction_id: txHash, output_index: outputIndex,
      })),
      outputs: tx.outputs.map(({ address, value }) => ({
        address, lovelace: (value.lovelace ?? 0n).toString(),
        role: address === deployment.address ? "VAULT_CONTINUATION" : address === adapter.address
          ? "ESCROW_OPEN" : address === payout ? "IMMUTABLE_PAYOUT" : "CHANGE",
        assetsSummary: Object.entries(value).filter(([unit]) => unit !== "lovelace")
          .map(([unit, quantity]) => `${quantity} ${unit}`).join(", "),
      })),
      blockReasons: [],
      canSign: true,
      canSubmit: true,
    };
    return NextResponse.json(review);
  } catch (error) {
    console.error("Yaci transaction preparation rejected:", error instanceof Error ? error.message : "unknown failure");
    return NextResponse.json({
      ...unavailable, status: "BLOCKED", statusCode: "GATE_BLOCKED",
      blueprintVerified: true,
      reason: "The Yaci builder rejected the transaction or its live inputs.",
      blockReasons: [],
    }, { status: 422 });
  }
}
