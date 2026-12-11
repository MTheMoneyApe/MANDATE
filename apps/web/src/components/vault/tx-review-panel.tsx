"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Ban,
  FileCode2,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import type { VaultRecord } from "@/lib/types/ui";
import type {
  MandateUiAction,
  PreparedTransactionReview,
  TargetChainEnvironment,
} from "@/lib/transactions/types";
import { useWallet } from "@/components/wallet/wallet-provider";
import { formatAda, shortHash } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function TxReviewPanel({
  actions,
  vault,
  title = "Transaction Review (M05-C · ABI v3 / M02-D)",
}: {
  actions: MandateUiAction[];
  vault?: VaultRecord;
  title?: string;
}) {
  const { snapshot } = useWallet();
  const [selectedAction, setSelectedAction] = useState<MandateUiAction>(
    actions[0]
  );
  const [environment, setEnvironment] =
    useState<TargetChainEnvironment>("preprod");
  const [review, setReview] = useState<PreparedTransactionReview | null>(null);
  const [loading, setLoading] = useState(false);

  const handlePrepare = async () => {
    setLoading(true);
    try {
      const res = await globalThis.fetch("/api/transactions/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uiAction: selectedAction,
          environment,
          walletConnected: snapshot.connectionMode === "cip30",
          networkStatus: snapshot.networkStatus,
          vaultDatum: vault?.datum,
        }),
      });
      const data = (await res.json()) as PreparedTransactionReview;
      setReview(data);
    } catch {
      setReview({
        uiAction: selectedAction,
        onChainAction:
          selectedAction === "RegisterAgent" || selectedAction === "RotateAgent"
            ? "UpdatePolicy"
            : selectedAction,
        environment,
        status: "UNAVAILABLE",
        statusCode: "VAULT_DEPLOYMENT_UNAVAILABLE",
        reason: "Unable to contact /api/transactions/prepare endpoint.",
        meshBuilderContract: {
          module: "off-chain/src/vault/builders.ts",
          method: selectedAction,
          blueprintValidator: "vault.vault.mint",
          supportsReferenceScript: true,
          referenceScriptHelper: "vaultScriptSource(deployment, reference)",
        },
        blueprintVerified: false,
        verifiedArtifacts: {
          abiVersion: 3,
          vaultBytecodePreserved: false,
          blueprintSha256: null,
          scriptHash: null,
          referenceScriptStatus: "UNAVAILABLE",
          referenceScriptRef: null,
        },
        escrowAdapterKind: null,
        dexAdapterLabel: null,
        escrowDisclaimer: null,
        unsignedCborHex: null,
        inputs: [],
        referenceInputs: [],
        referenceInputDetails: [],
        outputs: [],
        estimatedFeeLovelace: null,
        feeSummary: {
          status:
            environment === "preprod"
              ? "FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL"
              : "UNAVAILABLE",
          lovelace: null,
          source:
            environment === "preprod" ? "preprod-eval-required" : "unavailable",
          disclaimer:
            environment === "preprod"
              ? "FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL: Real Preprod fee requires live Preprod evaluation."
              : "Unable to evaluate transaction fee.",
        },
        collateralRequired: selectedAction !== "CreateVault",
        payoutAddress: vault?.datum.payout ?? null,
        scriptHash: null,
        threadNftUnit: vault
          ? `${vault.threadNftPolicy}${vault.threadNftName}`
          : null,
        orderMarkerUnit: null,
        nextNonce: vault ? vault.datum.nonce + 1 : null,
        nextPolicyVersion: vault ? vault.datum.policy_version : null,
        escrowDatumPreview: null,
        blockReasons: [],
        canSign: false,
        canSubmit: false,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label={title}
      className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4 text-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FileCode2 className="h-4 w-4 text-fg-muted" aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
              {title}
            </h2>
            <Badge variant="warning">PREPROD / MAINNET BLOCKED (UNTIL M06-C)</Badge>
            <Badge variant="neutral">M06-B REFERENCE SCRIPTS</Badge>
            <Badge variant="warning">SIMULATED DEX (MINSWAP V2: NO-GO)</Badge>
          </div>
          <p className="text-fg-muted">
            Prepares unsigned Cardano transaction review with Reference Inputs
            (Vault Reference Script UTxO + Oracle Reference Input), verified
            artifacts (ABI v3, CIP-57 blueprint SHA-256, script hash, MeshJS
            M06-B builders), and non-hardcoded fee provenance (
            <span className="font-mono">
              FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL
            </span>{" "}
            on Preprod).
          </p>
        </div>
      </div>

      {/* Action + Environment Controls */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="block space-y-1">
          <span className="text-fg-muted">Action</span>
          <select
            value={selectedAction}
            onChange={(e) => {
              setSelectedAction(e.target.value as MandateUiAction);
              setReview(null);
            }}
            className="rounded-md border border-border-strong bg-canvas px-3 py-1.5 font-mono text-xs text-fg-primary"
          >
            {actions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-fg-muted">Target Environment</span>
          <select
            value={environment}
            onChange={(e) => {
              setEnvironment(e.target.value as TargetChainEnvironment);
              setReview(null);
            }}
            className="rounded-md border border-border-strong bg-canvas px-3 py-1.5 font-mono text-xs text-fg-primary"
          >
            <option value="preprod">Cardano Preprod (Signing Disabled)</option>
            <option value="yaci-devnet">
              Yaci DevKit (Isolated Test Wallets Only)
            </option>
          </select>
        </label>

        <Button
          variant="primary"
          size="sm"
          disabled={loading}
          onClick={() => void handlePrepare()}
        >
          {loading && (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          )}
          Prepare Transaction Review
        </Button>
      </div>

      {/* Review Output */}
      {review && (
        <div className="space-y-3 rounded-md border border-border-subtle bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-fg-primary">
                {review.uiAction}
                {review.uiAction !== review.onChainAction
                  ? ` -> ${review.onChainAction}`
                  : ""}
              </span>
              <Badge
                variant={
                  review.status === "PREPARED_CBOR"
                    ? "positive"
                    : review.status === "UNAVAILABLE"
                      ? "warning"
                      : "critical"
                }
              >
                {review.status} · {review.statusCode}
              </Badge>
            </div>

            <div className="flex items-center gap-1.5">
              <Badge variant={review.canSign ? "warning" : "neutral"}>
                Sign: {review.canSign ? "YACI TEST ONLY" : "DISABLED"}
              </Badge>
              <Badge variant={review.canSubmit ? "warning" : "neutral"}>
                Submit: {review.canSubmit ? "YACI TEST ONLY" : "DISABLED"}
              </Badge>
            </div>
          </div>

          <p className="text-fg-secondary">{review.reason}</p>

          {review.escrowDisclaimer && (
            <div className="flex items-start gap-2 rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 text-[var(--status-warning)]">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                <strong>{review.escrowAdapterKind}:</strong>{" "}
                {review.escrowDisclaimer}
              </span>
            </div>
          )}

          <dl className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 sm:grid-cols-3">
            <div>
              <dt className="text-fg-muted">Script Hash (ABI v{review.verifiedArtifacts.abiVersion})</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {review.scriptHash ? shortHash(review.scriptHash, 10, 6) : "UNAVAILABLE"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Costes / Fee &amp; Collateral</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {review.feeSummary.status === "YACI_INDICATIVE_ESTIMATE" &&
                review.feeSummary.lovelace
                  ? `${formatAda(review.feeSummary.lovelace, 4)} (Yaci indicative)`
                  : review.feeSummary.status}{" "}
                · Collateral: {review.collateralRequired ? "Required" : "None"}
              </dd>
              <p className="mt-0.5 text-[10px] text-fg-muted">
                {review.feeSummary.disclaimer}
              </p>
            </div>
            <div>
              <dt className="text-fg-muted">Next Nonce / Policy v</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {review.nextNonce !== null ? `Nonce ${review.nextNonce}` : "—"} ·{" "}
                {review.nextPolicyVersion !== null
                  ? `v${review.nextPolicyVersion}`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">MeshJS Builder Contract (M06-B)</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.meshBuilderContract.method}
                {review.meshBuilderContract.supportsReferenceScript &&
                review.meshBuilderContract.referenceScriptHelper
                  ? ` · ${review.meshBuilderContract.referenceScriptHelper}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">CIP-57 Blueprint &amp; SHA-256</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.blueprintVerified ? "VERIFIED" : "UNAVAILABLE"} (
                {review.meshBuilderContract.blueprintValidator})
                {review.verifiedArtifacts.blueprintSha256
                  ? ` · ${shortHash(review.verifiedArtifacts.blueprintSha256, 8, 6)}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Reference Script Status</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.verifiedArtifacts.referenceScriptStatus}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">DEX Settlement Adapter</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.dexAdapterLabel
                  ? `${review.dexAdapterLabel} (Minswap V2: NO-GO)`
                  : "N/A (Vault Admin)"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-fg-muted">
                Reference Inputs ({review.referenceInputDetails.length})
              </dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.referenceInputDetails.length > 0 ? (
                  <ul className="space-y-0.5">
                    {review.referenceInputDetails.map((ref) => (
                      <li key={`${ref.role}-${ref.txHash}#${ref.outputIndex}`}>
                        <span className="text-fg-muted">{ref.role}:</span>{" "}
                        {shortHash(ref.txHash, 10, 6)}#{ref.outputIndex}
                      </li>
                    ))}
                  </ul>
                ) : (
                  "None attached (attached-bytecode fallback or unavailable)"
                )}
              </dd>
            </div>
            <div className="sm:col-span-3">
              <dt className="text-fg-muted">Immutable Payout Address</dt>
              <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-primary">
                {review.payoutAddress ?? "—"}
              </dd>
            </div>
            <div className="sm:col-span-3">
              <dt className="text-fg-muted">Unsigned Transaction CBOR</dt>
              <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-secondary">
                {review.unsignedCborHex
                  ? `${review.unsignedCborHex.slice(0, 96)}... (${review.unsignedCborHex.length / 2} bytes)`
                  : "UNAVAILABLE — No unsigned CBOR fabricated without verified deployment & UTxOs."}
              </dd>
            </div>
          </dl>

          {review.blockReasons.length > 0 && (
            <ul className="space-y-1.5 border-t border-border-subtle pt-3">
              {review.blockReasons.map((br) => (
                <li
                  key={br.code}
                  className="flex items-start gap-2 text-[var(--status-critical)]"
                >
                  <ShieldAlert
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="font-mono">{br.code}:</strong>{" "}
                    <span className="text-fg-secondary">{br.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center gap-2 border-t border-border-subtle pt-2.5 text-[11px] text-fg-muted">
            <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Preprod and Mainnet signing &amp; submission remain unconditionally
              disabled (blocked until M06-C).
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
