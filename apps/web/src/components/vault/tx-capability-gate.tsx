"use client";

import React, { useMemo } from "react";
import { Ban, Lock, ShieldAlert, CheckCircle2 } from "lucide-react";
import type { VaultActionType, VaultRecord } from "@/lib/types/ui-bridge";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { useWallet } from "@/components/wallet/wallet-provider";
import { useDataSource } from "@/components/data/data-source-provider";
import { Badge } from "@/components/ui/badge";

export function TxCapabilityGate({
  action,
  vault,
  referenceNowMs,
}: {
  action: VaultActionType;
  vault?: VaultRecord;
  referenceNowMs: number;
}) {
  const { snapshot } = useWallet();
  const { liveVaults } = useDataSource();

  const evaluation = useMemo(() => {
    return evaluateTxCapabilities({
      action,
      walletConnected: snapshot.connectionMode === "cip30",
      networkStatus: snapshot.networkStatus,
      deploymentVerified: liveVaults?.deploymentVerified ?? false,
      abiVersion: vault?.datum.version ?? 2,
      nowMs: referenceNowMs,
      vaultDatum: vault?.datum,
      vaultIdentity: vault
        ? {
            threadNftPolicy: vault.threadNftPolicy,
            threadNftName: vault.threadNftName,
            vaultRef: vault.vaultRef,
          }
        : undefined,
      ownerAuthorized: false,
    });
  }, [action, liveVaults?.deploymentVerified, referenceNowMs, snapshot, vault]);

  return (
    <section
      aria-label={`Transaction capability gate for ${action}`}
      className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
          <h3 className="font-semibold text-fg-primary">
            Fail-Closed Transaction Gate ·{" "}
            <span className="font-mono">{action}</span>
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={evaluation.canPrepare ? "positive" : "critical"}>
            Prepare: {evaluation.canPrepare ? "READY" : "BLOCKED"}
          </Badge>
          <Badge variant="warning">Sign: DISABLED (M05-B)</Badge>
          <Badge variant="warning">Submit: DISABLED (M05-B)</Badge>
        </div>
      </div>

      {evaluation.escrowRecoveryNote && (
        <div className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 text-[var(--status-warning)]">
          {evaluation.escrowRecoveryNote}
        </div>
      )}

      {evaluation.prepareBlockReasons.length > 0 ? (
        <ul className="space-y-1.5">
          {evaluation.prepareBlockReasons.map((reason) => (
            <li
              key={reason.code}
              className="flex items-start gap-2 rounded border border-border-subtle bg-canvas px-2.5 py-2"
            >
              <ShieldAlert
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-critical)]"
                aria-hidden="true"
              />
              <div>
                <span className="font-mono text-[11px] font-medium text-fg-primary">
                  {reason.code}
                </span>
                <p className="text-fg-secondary">{reason.message}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-2 text-[var(--status-positive)]">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>All prepare preconditions satisfied.</span>
        </div>
      )}

      <div className="flex items-center gap-2 border-t border-border-subtle pt-2.5 text-[11px] text-fg-muted">
        <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {evaluation.signBlockReason.message} {evaluation.submitBlockReason.message}
        </span>
      </div>
    </section>
  );
}
