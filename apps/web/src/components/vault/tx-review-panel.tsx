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
  title = "Unsigned transaction review",
}: {
  actions: MandateUiAction[];
  vault?: VaultRecord;
  title?: string;
}) {
  const { snapshot, signAndSubmitPreprodTx } = useWallet();
  const [selectedAction, setSelectedAction] = useState<MandateUiAction>(
    actions[0]
  );
  const [environment, setEnvironment] =
    useState<TargetChainEnvironment>("preprod");
  const [review, setReview] = useState<PreparedTransactionReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [submittedTxHash, setSubmittedTxHash] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [yaciParameters, setYaciParameters] = useState("");
  const [parameterError, setParameterError] = useState(false);

  const canSignAndSubmitPreprod = Boolean(
    review &&
      environment === "preprod" &&
      review.canSign &&
      review.canSubmit &&
      review.unsignedCborHex &&
      snapshot.networkStatus === "PREPROD_VERIFIED"
  );

  const handleSignAndSubmitPreprod = async () => {
    if (!canSignAndSubmitPreprod || !review?.unsignedCborHex) return;
    setSigning(true);
    setSignError(null);
    setSubmittedTxHash(null);
    try {
      const result = await signAndSubmitPreprodTx(review.unsignedCborHex);
      setSubmittedTxHash(result.txHash);
    } catch (err) {
      setSignError(
        err instanceof Error
          ? err.message
          : "Preprod signing or submission failed."
      );
    } finally {
      setSigning(false);
    }
  };

  const handlePrepare = async () => {
    let parameters: unknown;
    if (environment === "yaci-devnet") {
      try {
        parameters = JSON.parse(yaciParameters);
        if (!parameters || typeof parameters !== "object" || Array.isArray(parameters)) throw new Error();
      } catch {
        setParameterError(true);
        setReview(null);
        return;
      }
    }
    setParameterError(false);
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
          parameters,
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
        },
        blueprintVerified: false,
        escrowAdapterKind: null,
        dexAdapterLabel: null,
        escrowDisclaimer: null,
        unsignedCborHex: null,
        inputs: [],
        referenceInputs: [],
        outputs: [],
        estimatedFeeLovelace: null,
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
            <Badge variant="neutral">SIMULATED DEX</Badge>
          </div>
          <p className="text-fg-muted">
            Inspect an unsigned transaction and its preparation requirements. Live Minswap execution is unavailable.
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

      {environment === "yaci-devnet" && (
        <label className="block space-y-1">
          <span className="text-fg-muted">Yaci transaction parameters (public JSON)</span>
          <textarea
            value={yaciParameters}
            onChange={(event) => {
              setYaciParameters(event.target.value);
              setParameterError(false);
              setReview(null);
            }}
            className="block w-full rounded-md border border-border-strong bg-canvas p-2 font-mono"
            rows={4}
          />
          {parameterError && <p role="alert">Enter a JSON object with the public transaction parameters.</p>}
        </label>
      )}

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
                      ? "neutral"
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
            <div className="flex items-start gap-2 border-t border-border-subtle pt-2.5 text-fg-muted">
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
              <dt className="text-fg-muted">Script Hash</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {review.scriptHash ? shortHash(review.scriptHash, 10, 6) : "UNAVAILABLE"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Estimated Fee / Collateral</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {review.estimatedFeeLovelace
                  ? formatAda(review.estimatedFeeLovelace, 4)
                  : "UNAVAILABLE"}{" "}
                · Collateral: {review.collateralRequired ? "Required" : "None"}
              </dd>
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
              <dt className="text-fg-muted">MeshJS Builder Contract</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.meshBuilderContract.method}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">CIP-57 Blueprint</dt>
              <dd className="mt-0.5 font-mono text-[11px] text-fg-primary">
                {review.blueprintVerified ? "VERIFIED" : "UNAVAILABLE"} (
                {review.meshBuilderContract.blueprintValidator})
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
                  : "UNAVAILABLE — No unsigned CBOR without live Yaci inputs."}
                {review.unsignedCborHex && (
                  <a
                    className="ml-2 underline"
                    href={`data:text/plain,${review.unsignedCborHex}`}
                    download="mandate-yaci-unsigned.cbor.hex"
                  >
                    Download unsigned CBOR
                  </a>
                )}
              </dd>
            </div>
          </dl>

          {review.blueprintSha256 && (
            <p className="break-all font-mono">Blueprint SHA-256 {review.blueprintSha256}</p>
          )}
          {review.status === "PREPARED_CBOR" && review.referenceInputs.length > 0 && (
            <div className="space-y-1">
              <p>Reference inputs</p>
              <ul className="break-all font-mono">
                {review.referenceInputs.map((ref) => {
                  const outRef = `${ref.transaction_id}#${ref.output_index}`;
                  return <li key={outRef}>{outRef}</li>;
                })}
              </ul>
            </div>
          )}

          {review.blockReasons.length > 0 && (
            <ul className="space-y-1.5 border-t border-border-subtle pt-3">
              {review.blockReasons.map((br) => (
                <li
                  key={br.code}
                  className="flex items-start gap-2 text-fg-muted [overflow-wrap:anywhere]"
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

          {canSignAndSubmitPreprod && (
            <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-3">
              <Button
                variant="primary"
                size="sm"
                disabled={signing || !canSignAndSubmitPreprod}
                onClick={() => void handleSignAndSubmitPreprod()}
              >
                {signing && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                Sign &amp; Submit on Preprod
              </Button>
              <span className="text-[11px] text-fg-muted">
                3-layer Mainnet guard active · Preprod testnet only
              </span>
            </div>
          )}

          {submittedTxHash && (
            <div
              role="status"
              className="rounded border border-border-subtle bg-surface p-2.5 font-mono text-[11px] text-[var(--status-positive)] break-all"
            >
              Preprod Tx Submitted: {submittedTxHash}
            </div>
          )}

          {signError && (
            <div
              role="alert"
              className="rounded border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-2.5 text-[11px] text-[var(--status-critical)]"
            >
              {signError}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-border-subtle pt-2.5 text-[11px] text-fg-muted">
            <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Mainnet signing &amp; submission remain unconditionally disabled.
              Preprod signing requires PREPROD_VERIFIED and
              MANDATE_ENABLE_PREPROD_PREPARE=1.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
