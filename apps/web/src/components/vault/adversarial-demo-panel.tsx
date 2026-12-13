"use client";

import React, { useMemo, useState } from "react";
import { ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import type { VaultRecord } from "@/lib/types/ui";
import {
  evaluateTxCapabilities,
  type TxCapabilityEvaluation,
} from "@/lib/domain/tx-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type AdversarialVectorId =
  | "M01_SLIPPAGE_BREACH"
  | "BATCHER_FEE_AND_BUDGET"
  | "AGENT_CANCELLER_HIJACK";

interface AdversarialVectorMeta {
  id: AdversarialVectorId;
  label: string;
  summary: string;
  expectedCode: string;
}

const VECTORS: AdversarialVectorMeta[] = [
  {
    id: "M01_SLIPPAGE_BREACH",
    label: "(a) Slippage Breach (M01)",
    summary:
      "120 tADA @ 0.652, 1% max slippage -> attacker proposes 77.22 USDM (77,220,000) vs mandatory floor 77.4576 USDM (77,457,600).",
    expectedCode: "SLIPPAGE_THRESHOLD_BREACH",
  },
  {
    id: "BATCHER_FEE_AND_BUDGET",
    label: "(b) Batcher Fee / Daily Budget",
    summary:
      "Compromised agent inflates batcher_fee_lovelace to 5 ADA (> 2 ADA policy cap) and attempts to exceed max_daily_lovelace.",
    expectedCode: "BATCHER_FEE_EXCEEDED",
  },
  {
    id: "AGENT_CANCELLER_HIJACK",
    label: "(c) Agent Canceller Hijack",
    summary:
      "Compromised agent attempts to assign agent_pkh as OrderCanceller on the Minswap V2 OrderUTxO.",
    expectedCode: "INVALID_ORDER_CANCELLER",
  },
];

export function AdversarialDemoPanel({
  vault,
  referenceNowMs,
}: {
  vault: VaultRecord;
  referenceNowMs: number;
}) {
  const [selectedVector, setSelectedVector] =
    useState<AdversarialVectorId | null>("M01_SLIPPAGE_BREACH");

  const evaluation = useMemo<TxCapabilityEvaluation | null>(() => {
    if (!selectedVector) return null;

    const baseDatum = {
      ...vault.datum,
      version: 4 as const,
      status: { tag: "Idle" as const },
      last_execution_end_ms: referenceNowMs - vault.datum.policy.cooldown_ms - 60_000,
    };

    const baseOracle = {
      feedAuthenticated: true,
      updaterHash: baseDatum.policy.oracle.updater.hash,
      observedAtMs: referenceNowMs - 10_000,
      numerator: 652n,
      denominator: 1000n,
      sequence: vault.oracleDatum.sequence,
    };

    const baseIdentity = {
      threadNftPolicy: vault.threadNftPolicy,
      threadNftName: vault.threadNftName,
      vaultRef: vault.vaultRef,
    };

    if (selectedVector === "M01_SLIPPAGE_BREACH") {
      return evaluateTxCapabilities({
        action: "SubmitRebalance",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs: referenceNowMs,
        vaultDatum: baseDatum,
        vaultIdentity: baseIdentity,
        authenticatedOracle: baseOracle,
        observationCount: 48,
        batcherFeeLovelace: 1_500_000n,
        orderCanceller: {
          tag: "CancellerAdapter",
          adapter_script: baseDatum.policy.adapter_script,
        },
        proposalIntent: {
          vault_ref: vault.vaultRef,
          expected_nonce: baseDatum.nonce,
          policy_version: baseDatum.policy_version,
          oracle_ref: { transaction_id: "oracle_ref_tx", output_index: 0 },
          oracle_sequence: baseOracle.sequence,
          offer: baseDatum.policy.oracle.offer,
          ask: baseDatum.policy.oracle.ask,
          offered_atoms: "120000000", // 120 tADA
          min_out_atoms: "77220000", // 77.22 USDM < 77,457,600 floor
          order_expires_at_ms: referenceNowMs + 600_000,
          expires_at_ms: referenceNowMs + 120_000,
        },
      });
    }

    if (selectedVector === "BATCHER_FEE_AND_BUDGET") {
      const excessiveOffered = (
        BigInt(baseDatum.policy.max_daily_lovelace) + 1_000_000n
      ).toString();
      return evaluateTxCapabilities({
        action: "SubmitRebalance",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs: referenceNowMs,
        vaultDatum: baseDatum,
        vaultIdentity: baseIdentity,
        authenticatedOracle: baseOracle,
        observationCount: 48,
        batcherFeeLovelace: 5_000_000n, // 5 ADA > 2 ADA max_batcher_fee_lovelace
        globalMaxBatcherFeeLovelace: 3_000_000n,
        orderCanceller: {
          tag: "CancellerOwner",
          owner_pkh: baseDatum.owner.hash,
        },
        proposalIntent: {
          vault_ref: vault.vaultRef,
          expected_nonce: baseDatum.nonce,
          policy_version: baseDatum.policy_version,
          oracle_ref: { transaction_id: "oracle_ref_tx", output_index: 0 },
          oracle_sequence: baseOracle.sequence,
          offer: baseDatum.policy.oracle.offer,
          ask: baseDatum.policy.oracle.ask,
          offered_atoms: excessiveOffered,
          min_out_atoms: "999999999999",
          order_expires_at_ms: referenceNowMs + 600_000,
          expires_at_ms: referenceNowMs + 120_000,
        },
      });
    }

    // AGENT_CANCELLER_HIJACK
    return evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 4,
      nowMs: referenceNowMs,
      vaultDatum: baseDatum,
      vaultIdentity: baseIdentity,
      authenticatedOracle: baseOracle,
      observationCount: 48,
      batcherFeeLovelace: 1_500_000n,
      orderCanceller: {
        tag: "CancellerAgent",
        agent_pkh:
          baseDatum.agent?.key ??
          "5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f607",
      },
      proposalIntent: {
        vault_ref: vault.vaultRef,
        expected_nonce: baseDatum.nonce,
        policy_version: baseDatum.policy_version,
        oracle_ref: { transaction_id: "oracle_ref_tx", output_index: 0 },
        oracle_sequence: baseOracle.sequence,
        offer: baseDatum.policy.oracle.offer,
        ask: baseDatum.policy.oracle.ask,
        offered_atoms: "120000000",
        min_out_atoms: "77457600",
        order_expires_at_ms: referenceNowMs + 600_000,
        expires_at_ms: referenceNowMs + 120_000,
      },
    });
  }, [selectedVector, vault, referenceNowMs]);

  const activeMeta = VECTORS.find((v) => v.id === selectedVector);

  return (
    <section
      aria-labelledby="adversarial-demo-heading"
      className="rounded-lg border border-border-subtle bg-surface p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Zap className="h-4 w-4 text-[var(--status-critical)]" aria-hidden="true" />
            <h2
              id="adversarial-demo-heading"
              className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
            >
              Adversarial Demo Mode · Compromised Agent Simulation
            </h2>
            <Badge variant="demo">ABI v4 TX-GATE</Badge>
          </div>
          <p className="text-xs text-fg-muted">
            Reproducibly simulate a rogue agent attempting to violate on-chain
            invariants. The final enforcement authority is the{" "}
            <strong className="text-fg-primary">Aiken Plutus V3 smart contract</strong>{" "}
            on Cardano.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {VECTORS.map((v) => (
          <Button
            key={v.id}
            type="button"
            size="sm"
            variant={selectedVector === v.id ? "primary" : "outline"}
            onClick={() => setSelectedVector(v.id)}
          >
            {v.label}
          </Button>
        ))}
      </div>

      {activeMeta && evaluation && (
        <div className="rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--status-critical)]">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Attack Blocked by tx-gate (canPrepare: {String(evaluation.canPrepare)})</span>
            </div>
            <Badge variant="critical">REJECTED</Badge>
          </div>

          <p className="text-fg-primary">{activeMeta.summary}</p>

          <div className="space-y-1.5">
            {evaluation.prepareBlockReasons.map((reason) => (
              <div
                key={`${reason.code}-${reason.message}`}
                className="rounded border border-border-subtle bg-surface p-2.5 font-mono text-[11px] space-y-0.5"
              >
                <div className="font-semibold text-[var(--status-critical)]">
                  CODE: {reason.code}
                </div>
                <div className="text-fg-muted font-sans">{reason.message}</div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-fg-muted pt-1 border-t border-border-subtle">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--status-positive)] shrink-0" aria-hidden="true" />
            <span>
              Even if an attacker bypassed the frontend entirely, the Aiken
              Plutus V3 validator rejects this transaction on-chain.
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
