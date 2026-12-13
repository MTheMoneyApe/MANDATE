"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  ShieldOff,
} from "lucide-react";
import type { SecurityAlertItem, SecurityConditionCode, VaultRecord } from "@/lib/types/ui";
import { walletAdapter } from "@/lib/adapters";
import {
  getAvailableDailyLovelace,
  getRemainingCooldownMs,
  isOracleFresh,
} from "@/lib/domain/policy-math";
import {
  formatAda,
  formatAtoms,
  formatDurationMs,
  formatUsd,
  formatUtcTimestamp,
  shortHash,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SecurityAlert } from "@/components/ui/security-alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { AdversarialDemoPanel } from "@/components/vault/adversarial-demo-panel";

type SimulatedState =
  | "LIVE_FIXTURE"
  | "COOLDOWN_ACTIVE"
  | "POLICY_VIOLATION"
  | "AGENT_EXPIRED"
  | "BUDGET_EXHAUSTED"
  | "ORACLE_STALE"
  | "TX_PENDING"
  | "TX_FAILED";

const SIMULATOR_OPTIONS: { id: SimulatedState; label: string }[] = [
  { id: "LIVE_FIXTURE", label: "Fixture Default" },
  { id: "COOLDOWN_ACTIVE", label: "Cooldown Active" },
  { id: "POLICY_VIOLATION", label: "Policy Violation" },
  { id: "AGENT_EXPIRED", label: "Agent Expired" },
  { id: "BUDGET_EXHAUSTED", label: "Budget Exhausted" },
  { id: "ORACLE_STALE", label: "Oracle Stale" },
  { id: "TX_PENDING", label: "Tx Pending" },
  { id: "TX_FAILED", label: "Tx Failed" },
];

export function SecurityControls({
  vault,
  referenceNowMs,
}: {
  vault: VaultRecord;
  referenceNowMs: number;
}) {
  const [simulatedState, setSimulatedState] =
    useState<SimulatedState>("LIVE_FIXTURE");
  const [revokePreviewJson, setRevokePreviewJson] = useState<string | null>(
    null
  );
  const [withdrawPreviewJson, setWithdrawPreviewJson] = useState<string | null>(
    null
  );
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  const isPendingOrder = vault.datum.status.tag === "PendingRebalance";
  const oracleCheck = isOracleFresh(
    vault.oracleDatum,
    vault.datum.policy.max_oracle_age_ms,
    referenceNowMs
  );
  const remainingCooldownMs = getRemainingCooldownMs(
    vault.datum,
    referenceNowMs
  );
  const availableDailyLovelace = getAvailableDailyLovelace(vault.datum);

  const activeAlerts = useMemo<SecurityAlertItem[]>(() => {
    const items: SecurityAlertItem[] = [];

    if (remainingCooldownMs > 0 || simulatedState === "COOLDOWN_ACTIVE") {
      const displayMs =
        remainingCooldownMs > 0
          ? remainingCooldownMs
          : Math.max(1000, vault.datum.policy.cooldown_ms);
      items.push({
        code: "POLICY_VIOLATION",
        severity: "warning",
        title: `ABI v3 persistent cooldown active (${formatDurationMs(displayMs)} remaining)`,
        detail: `Next execution validity start L must satisfy L >= last_execution_end_ms + cooldown_ms (${formatDurationMs(
          vault.datum.policy.cooldown_ms
        )}).`,
        actionBlocked: "SubmitRebalance until cooldown elapses",
      });
    }

    if (isPendingOrder && vault.datum.status.tag === "PendingRebalance") {
      items.push({
        code: "PENDING_ORDER_ACTIVE",
        severity: "warning",
        title: "Pending rebalance order in escrow",
        detail: `${formatAtoms(
          vault.datum.status.order.offered_atoms,
          vault.offerAsset.decimals,
          2
        )} ${vault.offerAsset.ticker} plus deposit and batcher fee are locked in escrow (marker ${shortHash(
          vault.datum.status.order.marker_name
        )}). UpdatePolicy and CloseVault are locked until SettleRebalance or CancelRebalance resolves.`,
        actionBlocked: "UpdatePolicy, CloseVault, new SubmitRebalance",
      });
    }

    if (!vault.datum.agent) {
      items.push({
        code: "AGENT_REVOKED",
        severity: "info",
        title: "Agent authorization revoked (agent = None)",
        detail:
          "Autonomous SubmitRebalance is disabled. Owner retains full deposit, policy update, emergency withdraw, and close authority.",
        actionBlocked: "SubmitRebalance",
      });
    } else if (
      vault.datum.agent.valid_until_ms <= referenceNowMs ||
      simulatedState === "AGENT_EXPIRED"
    ) {
      items.push({
        code: "AGENT_EXPIRED",
        severity: "warning",
        title: "Agent credential expired",
        detail: `Agent valid_until_ms (${formatUtcTimestamp(
          vault.datum.agent.valid_until_ms
        )}) has elapsed. On-chain validator rejects SubmitRebalance when U > agent.valid_until_ms.`,
        actionBlocked: "SubmitRebalance",
      });
    }

    const used = BigInt(vault.datum.lovelace_used);
    const maxDaily = BigInt(vault.datum.policy.max_daily_lovelace);
    if (used >= maxDaily || simulatedState === "BUDGET_EXHAUSTED") {
      items.push({
        code: "BUDGET_EXHAUSTED",
        severity: "warning",
        title: "Daily capital budget exhausted",
        detail: `Gross notional cap (${formatAda(
          vault.datum.policy.max_daily_lovelace
        )}) reached for UTC day ${vault.datum.budget_day}. Counters reset only on the first SubmitRebalance of a subsequent UTC day; CancelRebalance does not refund capacity.`,
        actionBlocked: "SubmitRebalance until next UTC day",
      });
    }

    if (
      vault.datum.trades_used >= vault.datum.policy.max_trades_per_day &&
      simulatedState !== "BUDGET_EXHAUSTED"
    ) {
      items.push({
        code: "TRADES_EXHAUSTED",
        severity: "warning",
        title: "Daily transaction allowance exhausted",
        detail: `${vault.datum.trades_used} of ${vault.datum.policy.max_trades_per_day} daily rebalance attempts consumed.`,
        actionBlocked: "SubmitRebalance until next UTC day",
      });
    }

    if (!oracleCheck.fresh || simulatedState === "ORACLE_STALE") {
      items.push({
        code: "ORACLE_STALE",
        severity: "critical",
        title: "Oracle observation stale",
        detail:
          simulatedState === "ORACLE_STALE"
            ? `Simulated stale state: (U - 1) - observed_at_ms exceeds max_oracle_age_ms (${Math.round(
                vault.datum.policy.max_oracle_age_ms / 1000
              )}s). Admission validator rejects SubmitRebalance.`
            : oracleCheck.reason ?? "Oracle timestamp outside freshness window.",
        actionBlocked: "SubmitRebalance",
      });
    }

    if (simulatedState === "POLICY_VIOLATION") {
      items.push({
        code: "POLICY_VIOLATION",
        severity: "critical",
        title: "Policy violation detected (slippage / size bound)",
        detail: `Proposed intent min_out_atoms fell below mandatory_min_out_atoms ceil threshold at ${vault.datum.policy.max_slippage_bps} bps max slippage, or offered notional exceeded max_trade_lovelace (${formatAda(
          vault.datum.policy.max_trade_lovelace
        )}).`,
        actionBlocked: "SubmitRebalance rejected prior to submission",
      });
    }

    if (simulatedState === "TX_PENDING") {
      items.push({
        code: "TX_PENDING",
        severity: "info",
        title: "Demo transaction pending state preview",
        detail:
          "Illustrates an unconfirmed vault transition awaiting block inclusion. Concurrent transitions against the same vault UTxO nonce will fail due to eUTxO contention.",
      });
    }

    if (simulatedState === "TX_FAILED") {
      items.push({
        code: "TX_FAILED",
        severity: "critical",
        title: "Demo transaction failure state preview (Phase-2 rejection)",
        detail:
          "Simulated Plutus V3 script validation failure: expected_nonce mismatch or stale reference input. No vault funds moved; retry against current vault UTxO.",
      });
    }

    return items;
  }, [isPendingOrder, oracleCheck, referenceNowMs, remainingCooldownMs, simulatedState, vault]);

  const handlePreviewRevoke = () => {
    const preview = walletAdapter.buildUnsignedPreview("RevokeAgent", {
      vault_ref: vault.vaultRef,
      next_nonce: vault.datum.nonce + 1,
      next_policy_version: vault.datum.policy_version + 1,
      next_agent: null,
      preserves_pending_order: isPendingOrder,
    });
    setRevokePreviewJson(JSON.stringify(preview, null, 2));
  };

  const handlePreviewEmergencyWithdraw = () => {
    const freeAssets = vault.holdings.map((h) => ({
      ticker: h.asset.ticker,
      vaultFreeAtoms: h.vaultFreeAtoms,
      escrowExcludedAtoms: h.escrowCommittedAtoms,
    }));
    const preview = walletAdapter.buildUnsignedPreview("EmergencyWithdraw", {
      vault_ref: vault.vaultRef,
      immutable_payout: vault.datum.payout,
      min_vault_lovelace_retained: vault.datum.policy.min_vault_lovelace,
      thread_nft_preserved: true,
      agent_revoked: true,
      next_nonce: vault.datum.nonce + 1,
      next_policy_version: vault.datum.policy_version + 1,
      withdrawable_free_balances: freeAssets,
    });
    setWithdrawPreviewJson(JSON.stringify(preview, null, 2));
  };

  return (
    <section aria-labelledby="security-controls-heading" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="security-controls-heading"
            className="text-sm font-semibold tracking-[-0.01em] text-fg-primary"
          >
            Security Controls &amp; Guardrail States
          </h2>
          <p className="text-xs text-fg-muted">
            Owner recovery controls and M01 on-chain rejection states.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Revoke Agent Dialog */}
          <Dialog open={revokeOpen} onOpenChange={setRevokeOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                Revoke Agent
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Revoke Agent Authorization</DialogTitle>
                <DialogDescription>
                  Sets <code className="font-mono text-xs">agent = None</code>,
                  increments <code className="font-mono text-xs">nonce</code> to{" "}
                  {vault.datum.nonce + 1} and{" "}
                  <code className="font-mono text-xs">policy_version</code> to{" "}
                  {vault.datum.policy_version + 1}.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-md border border-border-subtle bg-subtle p-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Vault</span>
                    <span className="font-medium text-fg-primary">{vault.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Current Agent</span>
                    <span className="font-mono text-fg-primary">
                      {vault.datum.agent
                        ? shortHash(vault.datum.agent.key)
                        : "None (Already Revoked)"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fg-muted">Pending Order Impact</span>
                    <span className="text-fg-primary">
                      {isPendingOrder
                        ? "Preserved (must settle or cancel separately)"
                        : "No pending order"}
                    </span>
                  </div>
                </div>

                {isPendingOrder && (
                  <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-[var(--status-warning)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Revoking the agent prevents new submissions, but does not
                      cancel an already-submitted escrow order.
                    </span>
                  </div>
                )}

                {revokePreviewJson && (
                  <div className="space-y-1.5">
                    <Badge variant="demo">DEMO UNSIGNED PAYLOAD — NO TX SENT</Badge>
                    <pre className="max-h-40 overflow-auto rounded-md border border-border-subtle bg-canvas p-2.5 font-mono text-[11px] text-fg-secondary">
                      {revokePreviewJson}
                    </pre>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRevokeOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={handlePreviewRevoke}
                  >
                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    Generate Demo Revoke Preview
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

          {/* Emergency Withdraw Dialog */}
          <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
            <DialogTrigger asChild>
              <Button variant="danger" size="sm">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Emergency Withdraw
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Emergency Withdrawal (Free Vault Capital)</DialogTitle>
                <DialogDescription>
                  Sweeps free capital held inside the Vault UTxO directly to your
                  immutable payout address while preserving min-ADA, Thread NFT,
                  and any pending escrow obligation. Automatically revokes the
                  agent.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-md border border-border-subtle bg-subtle p-3 space-y-2">
                  <div>
                    <span className="text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                      Immutable Payout Destination
                    </span>
                    <div className="mt-0.5 break-all font-mono text-[11px] text-fg-primary">
                      {vault.datum.payout}
                    </div>
                  </div>
                  <div className="border-t border-border-subtle pt-2 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-fg-muted">
                        Withdrawable (Vault Free)
                      </span>
                      <span className="font-mono font-medium text-fg-primary">
                        ${vault.demoVaultFreeValueUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })} (DEMO)
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fg-muted">
                        Excluded (Committed in Escrow)
                      </span>
                      <span className="font-mono text-[var(--status-warning)]">
                        ${vault.demoEscrowCommittedValueUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fg-muted">Min Vault Reserve Retained</span>
                      <span className="font-mono text-fg-secondary">
                        {formatAda(vault.datum.policy.min_vault_lovelace)}
                      </span>
                    </div>
                  </div>
                </div>

                {withdrawPreviewJson && (
                  <div className="space-y-1.5">
                    <Badge variant="demo">DEMO UNSIGNED PAYLOAD — NO TX SENT</Badge>
                    <pre className="max-h-40 overflow-auto rounded-md border border-border-subtle bg-canvas p-2.5 font-mono text-[11px] text-fg-secondary">
                      {withdrawPreviewJson}
                    </pre>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setWithdrawOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={handlePreviewEmergencyWithdraw}
                  >
                    Generate Demo Emergency Preview
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* ABI v3 Live Guardrails Strip */}
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border-subtle bg-surface p-3.5 text-xs sm:grid-cols-5">
        <div>
          <dt className="text-fg-muted">Cooldown Remaining</dt>
          <dd className="mt-0.5 font-mono font-medium text-fg-primary">
            {remainingCooldownMs > 0
              ? `${formatDurationMs(remainingCooldownMs)}`
              : "0s (Ready)"}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">Available Budget</dt>
          <dd className="mt-0.5 font-mono font-medium text-fg-primary">
            {formatAda(availableDailyLovelace, 0)}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">Agent Validity</dt>
          <dd className="mt-0.5 font-mono text-fg-primary">
            {vault.datum.agent
              ? vault.datum.agent.valid_until_ms > referenceNowMs
                ? formatUtcTimestamp(vault.datum.agent.valid_until_ms).slice(0, 10)
                : "Expired"
              : "Revoked"}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">Oracle Freshness</dt>
          <dd className="mt-0.5 font-mono text-fg-primary">
            {oracleCheck.fresh
              ? `Fresh (${Math.round(oracleCheck.ageMs / 1000)}s)`
              : `Stale (${Math.round(oracleCheck.ageMs / 1000)}s)`}
          </dd>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="text-fg-muted">Free / Committed</dt>
          <dd className="mt-0.5 font-mono text-fg-primary">
            {formatUsd(vault.demoVaultFreeValueUsd)} /{" "}
            {formatUsd(vault.demoEscrowCommittedValueUsd)}
          </dd>
        </div>
      </dl>

      {/* State Simulator Bar */}
      <div className="rounded-lg border border-border-subtle bg-surface p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <Lock className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
            <span className="font-medium text-fg-primary">
              Security State Inspector
            </span>
            <Badge variant="demo">DEMO PREVIEW</Badge>
          </div>
          <span className="text-[11px] text-fg-muted">
            Inspect how MANDATE surfaces ABI v3 failure and protection states
          </span>
        </div>

        <div
          role="group"
          aria-label="Simulate vault security states"
          className="flex flex-wrap gap-1.5"
        >
          {SIMULATOR_OPTIONS.map((opt) => {
            const active = simulatedState === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSimulatedState(opt.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border-subtle bg-canvas text-fg-secondary hover:border-border-strong hover:text-fg-primary"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Rendered Security Alerts */}
      {activeAlerts.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-md border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2.5 text-xs text-[var(--status-positive)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            All ABI v3 guardrails nominal: vault is Idle, cooldown cleared,
            oracle observation is fresh ({Math.round(oracleCheck.ageMs / 1000)}s),
            agent is active, and daily budget has remaining capacity.
          </span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {activeAlerts.map((alert, idx) => (
            <SecurityAlert
              key={`${alert.code as SecurityConditionCode}-${idx}`}
              alert={alert}
            />
          ))}
        </div>
      )}

      {/* Pending order escrow detail box if present */}
      {isPendingOrder && vault.datum.status.tag === "PendingRebalance" && (
        <div className="rounded-lg border border-[var(--status-warning-border)] bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock
                className="h-4 w-4 text-[var(--status-warning)]"
                aria-hidden="true"
              />
              <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-fg-primary">
                Committed Escrow Order Details
              </h3>
            </div>
            <Badge variant="warning">PendingRebalance</Badge>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-fg-muted">Offered Capital</dt>
              <dd className="mt-0.5 font-mono font-medium text-fg-primary">
                {formatAtoms(
                  vault.datum.status.order.offered_atoms,
                  vault.offerAsset.decimals,
                  2
                )}{" "}
                {vault.offerAsset.ticker}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Mandatory Min Net Output</dt>
              <dd className="mt-0.5 font-mono font-medium text-fg-primary">
                {formatAtoms(
                  vault.datum.status.order.min_out_atoms,
                  vault.askAsset.decimals,
                  2
                )}{" "}
                {vault.askAsset.ticker}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Escrow Deadline</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                {formatUtcTimestamp(vault.datum.status.order.expires_at_ms)}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Order Deposit</dt>
              <dd className="mt-0.5 font-mono text-fg-secondary">
                {formatAda(vault.datum.status.order.order_deposit_lovelace)}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Batcher Fee Cap</dt>
              <dd className="mt-0.5 font-mono text-fg-secondary">
                {formatAda(vault.datum.status.order.batcher_fee_lovelace)}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Order Marker Name</dt>
              <dd className="mt-0.5 font-mono text-fg-secondary">
                {shortHash(vault.datum.status.order.marker_name)}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Thread NFT Custody</dt>
              <dd className="mt-0.5 font-mono text-fg-primary">
                Retained in VaultValidator ({shortHash(vault.threadNftName)})
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap items-center gap-2 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => {
                const preview = walletAdapter.buildUnsignedPreview(
                  "SettleRebalance",
                  {
                    abi_version: 4,
                    vault_ref: vault.vaultRef,
                    adapter_script: vault.datum.policy.adapter_script,
                    expected_min_out:
                      vault.datum.status.tag === "PendingRebalance"
                        ? vault.datum.status.order.min_out_atoms
                        : "0",
                    next_status: "Idle",
                    next_nonce: vault.datum.nonce + 1,
                  }
                );
                setRevokePreviewJson(JSON.stringify(preview, null, 2));
              }}
            >
              Settle Rebalance
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const preview = walletAdapter.buildUnsignedPreview(
                  "CancelRebalance",
                  {
                    abi_version: 4,
                    vault_ref: vault.vaultRef,
                    canceller_allowed: [
                      "Owner (anytime)",
                      "Keeper / MinswapV2Adapter (after deadline)",
                    ],
                    next_status: "Idle",
                    next_nonce: vault.datum.nonce + 1,
                  }
                );
                setRevokePreviewJson(JSON.stringify(preview, null, 2));
              }}
            >
              Cancel Rebalance
            </Button>
            <span className="text-[11px] text-fg-muted">
              Note: <code className="font-mono">RevokeAgent</code> disables
              future trades but does NOT automatically recover funds committed
              to pending external orders.
            </span>
          </div>
        </div>
      )}

      <AdversarialDemoPanel vault={vault} referenceNowMs={referenceNowMs} />
    </section>
  );
}
