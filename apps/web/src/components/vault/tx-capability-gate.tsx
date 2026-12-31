"use client";

import React, { useMemo } from "react";
import { Address, HexBlob } from "@meshsdk/core-cst";
import { Lock, CheckCircle2 } from "lucide-react";
import type { VaultActionType, VaultRecord } from "@/lib/types/ui-bridge";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { useWallet } from "@/components/wallet/wallet-provider";
import { useDataSource } from "@/components/data/data-source-provider";
import { EXPECTED_VAULT_ABI_VERSION } from "@/lib/types/m01";

function extractWalletPaymentKeyHash(
  addressHex: string | null,
  addressBech32: string | null
): string | null {
  try {
    if (addressHex) {
      const addr = Address.fromBytes(HexBlob(addressHex.trim().toLowerCase()));
      const part = addr.getProps().paymentPart;
      if (part && part.type === 0) {
        return String(part.hash).toLowerCase();
      }
    } else if (addressBech32) {
      const addr = Address.fromBech32(addressBech32);
      const part = addr.getProps().paymentPart;
      if (part && part.type === 0) {
        return String(part.hash).toLowerCase();
      }
    }
  } catch {
    return null;
  }
  return null;
}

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

  const abiVersion = vault?.datum.version ?? EXPECTED_VAULT_ABI_VERSION;

  const ownerAuthorized = useMemo(() => {
    if (snapshot.connectionMode !== "cip30" || !vault) return false;
    if (vault.datum.owner.type !== "VerificationKey") return false;
    const walletPkh = extractWalletPaymentKeyHash(
      snapshot.changeAddressHex,
      snapshot.changeAddressBech32
    );
    if (!walletPkh) return false;
    return walletPkh === vault.datum.owner.hash.toLowerCase();
  }, [
    snapshot.connectionMode,
    snapshot.changeAddressHex,
    snapshot.changeAddressBech32,
    vault,
  ]);

  const evaluation = useMemo(() => {
    return evaluateTxCapabilities({
      action,
      walletConnected: snapshot.connectionMode === "cip30",
      networkStatus: snapshot.networkStatus,
      deploymentVerified: liveVaults?.deploymentVerified ?? false,
      abiVersion,
      nowMs: referenceNowMs,
      vaultDatum: vault?.datum,
      vaultIdentity: vault
        ? {
            threadNftPolicy: vault.threadNftPolicy,
            threadNftName: vault.threadNftName,
            vaultRef: vault.vaultRef,
          }
        : undefined,
      ownerAuthorized,
    });
  }, [
    abiVersion,
    action,
    liveVaults?.deploymentVerified,
    ownerAuthorized,
    referenceNowMs,
    snapshot,
    vault,
  ]);

  return (
    <section
      aria-label={`Transaction capability gate for ${action}`}
      className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
          <h3 className="font-medium text-fg-primary">Transaction checks</h3>
          <span className="text-fg-muted">{action}</span>
        </div>
        <span className="font-medium text-fg-secondary" role="status">
          {evaluation.canPrepare ? "Ready to prepare" : "Preparation locked"} ·{" "}
          {evaluation.canSign && evaluation.canSubmit
            ? "Preprod signing enabled"
            : "Signing and submission disabled"}
        </span>
      </div>
      {evaluation.escrowRecoveryNote && (
        <p className="text-fg-secondary">{evaluation.escrowRecoveryNote}</p>
      )}
      {evaluation.prepareBlockReasons.length > 0 ? (
        <ul className="divide-y divide-border-subtle border-t border-border-subtle">
          {evaluation.prepareBlockReasons.map(({ code, message }) => (
            <li
              key={code}
              className="grid items-baseline gap-1 py-2 sm:grid-cols-[14rem_1fr] sm:gap-4"
            >
              <code className="text-[11px] text-fg-primary [overflow-wrap:anywhere]">
                {code}
              </code>
              <span className="text-fg-muted">
                {code === "ABI_INCOMPATIBLE" && !vault
                  ? `Vault ABI v${EXPECTED_VAULT_ABI_VERSION} is required (received version ${abiVersion}).`
                  : code === "VAULT_DEPLOYMENT_UNAVAILABLE"
                    ? "No verified vault deployment on Preprod."
                    : code === "NETWORK_UNVERIFIED"
                      ? "Preprod requires independent network verification."
                      : code === "WALLET_DISCONNECTED"
                        ? "Connect a CIP-30 wallet to check preparation."
                        : message}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-2 text-[var(--status-positive)]">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>All prepare preconditions satisfied.</span>
        </div>
      )}

      <details className="text-fg-muted">
        <summary className="cursor-pointer hover:text-fg-primary">
          Signing restrictions
        </summary>
        <p className="mt-2">
          {evaluation.signBlockReason.message}{" "}
          {evaluation.submitBlockReason.message}
        </p>
      </details>
    </section>
  );
}
