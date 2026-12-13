"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Lock, ShieldCheck } from "lucide-react";
import type { VaultRecord } from "@/lib/types/ui";
import {
  getAvailableDailyLovelace,
  getRemainingCooldownMs,
  validateVaultPolicy,
} from "@/lib/domain/policy-math";
import { walletAdapter, DEMO_REFERENCE_NOW_MS } from "@/lib/adapters";
import {
  formatAda,
  formatDurationMs,
  formatUtcTimestamp,
  shortHash,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function PolicyEditor({ vault }: { vault: VaultRecord }) {
  const isPending = vault.datum.status.tag === "PendingRebalance";

  const [maxSlippageBps, setMaxSlippageBps] = useState(
    vault.datum.policy.max_slippage_bps
  );
  const [maxTradesPerDay, setMaxTradesPerDay] = useState(
    vault.datum.policy.max_trades_per_day
  );
  const [maxTradeAda, setMaxTradeAda] = useState(
    Number(BigInt(vault.datum.policy.max_trade_lovelace) / 1_000_000n)
  );
  const [maxDailyAda, setMaxDailyAda] = useState(
    Number(BigInt(vault.datum.policy.max_daily_lovelace) / 1_000_000n)
  );
  const [maxOracleAgeSec, setMaxOracleAgeSec] = useState(
    Math.round(vault.datum.policy.max_oracle_age_ms / 1000)
  );
  const [maxOrderLifetimeMin, setMaxOrderLifetimeMin] = useState(
    Math.round(vault.datum.policy.max_order_lifetime_ms / 60_000)
  );
  const [maxTradeBps, setMaxTradeBps] = useState(
    vault.datum.policy.max_trade_bps
  );
  const [cooldownSec, setCooldownSec] = useState(
    Math.round(vault.datum.policy.cooldown_ms / 1000)
  );
  const [maxBatcherFeeAda, setMaxBatcherFeeAda] = useState(
    Number(BigInt(vault.datum.policy.max_batcher_fee_lovelace) / 1_000_000n)
  );
  const [orderCancellerMode, setOrderCancellerMode] = useState<
    "owner" | "adapter"
  >("adapter");
  const [previewJson, setPreviewJson] = useState<string | null>(null);

  const remainingCooldownMs = getRemainingCooldownMs(
    vault.datum,
    DEMO_REFERENCE_NOW_MS
  );
  const availableDailyLovelace = getAvailableDailyLovelace(vault.datum);

  const maxBatcherFeeLovelace =
    BigInt(Math.max(0, Math.round(maxBatcherFeeAda * 1_000_000)));

  const errors = useMemo(
    () =>
      validateVaultPolicy({
        maxSlippageBps,
        maxTradesPerDay,
        maxTradeLovelace: BigInt(Math.max(0, Math.floor(maxTradeAda))) * 1_000_000n,
        maxDailyLovelace: BigInt(Math.max(0, Math.floor(maxDailyAda))) * 1_000_000n,
        maxOracleAgeMs: maxOracleAgeSec * 1000,
        maxOrderLifetimeMs: maxOrderLifetimeMin * 60_000,
        maxBatcherFeeLovelace,
        maxOrderDepositLovelace: BigInt(
          vault.datum.policy.max_order_deposit_lovelace
        ),
        minVaultLovelace: BigInt(vault.datum.policy.min_vault_lovelace),
        maxTradeBps,
        cooldownMs: cooldownSec * 1000,
      }),
    [
      maxSlippageBps,
      maxTradesPerDay,
      maxTradeAda,
      maxDailyAda,
      maxOracleAgeSec,
      maxOrderLifetimeMin,
      maxTradeBps,
      cooldownSec,
      maxBatcherFeeLovelace,
      vault.datum.policy.max_order_deposit_lovelace,
      vault.datum.policy.min_vault_lovelace,
    ]
  );

  const loweredBelowUsed =
    BigInt(Math.max(0, Math.floor(maxDailyAda))) * 1_000_000n <
    BigInt(vault.datum.lovelace_used);

  const handlePreviewUpdate = () => {
    const preview = walletAdapter.buildUnsignedPreview("UpdatePolicy", {
      abi_version: 4,
      vault_ref: vault.vaultRef,
      next_nonce: vault.datum.nonce + 1,
      next_policy_version: vault.datum.policy_version + 1,
      preserved_budget_day: vault.datum.budget_day,
      preserved_lovelace_used: vault.datum.lovelace_used,
      preserved_trades_used: vault.datum.trades_used,
      preserved_last_execution_end_ms: vault.datum.last_execution_end_ms,
      updated_policy: {
        max_slippage_bps: maxSlippageBps,
        max_trades_per_day: maxTradesPerDay,
        max_trade_lovelace: (BigInt(maxTradeAda) * 1_000_000n).toString(),
        max_daily_lovelace: (BigInt(maxDailyAda) * 1_000_000n).toString(),
        max_batcher_fee_lovelace: maxBatcherFeeLovelace.toString(),
        order_canceller:
          orderCancellerMode === "owner"
            ? { tag: "CancellerOwner", owner_pkh: vault.datum.owner.hash }
            : {
                tag: "CancellerAdapter",
                adapter_script: vault.datum.policy.adapter_script,
              },
        max_oracle_age_ms: maxOracleAgeSec * 1000,
        max_order_lifetime_ms: maxOrderLifetimeMin * 60_000,
        max_trade_bps: maxTradeBps,
        cooldown_ms: cooldownSec * 1000,
      },
    });
    setPreviewJson(JSON.stringify(preview, null, 2));
  };

  return (
    <div className="space-y-6">
      {isPending && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-xs text-[var(--status-warning)]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">
              UpdatePolicy locked while status is PendingRebalance
            </div>
            <p className="text-fg-secondary">
              Per M01 specification, policy parameters cannot be modified while
              an escrow order is open. Only{" "}
              <code className="font-mono">RevokeAgent</code>,{" "}
              <code className="font-mono">EmergencyWithdraw</code>,{" "}
              <code className="font-mono">SettleRebalance</code>, or{" "}
              <code className="font-mono">CancelRebalance</code> are permitted.
            </p>
          </div>
        </div>
      )}

      {/* Policy Bounds Form */}
      <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
              Financial Policy Bounds (v{vault.datum.policy_version})
            </h2>
            <p className="text-xs text-fg-muted">
              Updating policy increments policy_version and preserves daily
              consumption counters without reset.
            </p>
          </div>
          <Badge variant="demo">DEMO PREVIEW ONLY</Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Slippage (bps)
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxSlippageBps}
              onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Trade Notional (ADA)
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxTradeAda}
              onChange={(e) => setMaxTradeAda(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Daily Capital Budget (ADA)
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxDailyAda}
              onChange={(e) => setMaxDailyAda(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Trades / UTC Day
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxTradesPerDay}
              onChange={(e) => setMaxTradesPerDay(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Oracle Age (seconds)
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxOracleAgeSec}
              onChange={(e) => setMaxOracleAgeSec(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Order Lifetime (minutes)
            </span>
            <input
              type="number"
              disabled={isPending}
              value={maxOrderLifetimeMin}
              onChange={(e) => setMaxOrderLifetimeMin(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Trade Cap · Offered Inv. (bps · ABI v3)
            </span>
            <input
              type="number"
              min={1}
              max={10000}
              disabled={isPending}
              value={maxTradeBps}
              onChange={(e) => setMaxTradeBps(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Persistent Cooldown (seconds · ABI v4)
            </span>
            <input
              type="number"
              min={0}
              disabled={isPending}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Max Batcher Fee (ADA · ABI v4)
            </span>
            <input
              type="number"
              min={0.5}
              max={10}
              step={0.1}
              disabled={isPending}
              value={maxBatcherFeeAda}
              onChange={(e) => setMaxBatcherFeeAda(Number(e.target.value))}
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            />
            <span className="text-[11px] text-fg-muted">
              Bounded by policy ({maxBatcherFeeLovelace.toString()} lovelace) &amp; Settings global cap.
            </span>
          </label>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-fg-primary">
              Order Canceller (ABI v4 · Never Agent)
            </span>
            <select
              disabled={isPending}
              value={orderCancellerMode}
              onChange={(e) =>
                setOrderCancellerMode(e.target.value as "owner" | "adapter")
              }
              className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary disabled:opacity-50"
            >
              <option value="adapter">MinswapV2Adapter (after deadline)</option>
              <option value="owner">Owner (owner_pkh anytime)</option>
            </select>
            <span className="text-[11px] text-fg-muted">
              agent_pkh is unconditionally forbidden as OrderCanceller on-chain.
            </span>
          </label>
        </div>

        {/* ABI v3 Live State Summary */}
        <div className="grid grid-cols-1 gap-3 rounded-md border border-border-subtle bg-canvas p-3 text-xs sm:grid-cols-3">
          <div>
            <span className="text-fg-muted">Cooldown Remaining</span>
            <div className="mt-0.5 font-mono font-medium text-fg-primary">
              {remainingCooldownMs > 0
                ? `${formatDurationMs(remainingCooldownMs)} active`
                : "0s (Ready)"}
            </div>
          </div>
          <div>
            <span className="text-fg-muted">Available Daily Budget</span>
            <div className="mt-0.5 font-mono font-medium text-fg-primary">
              {formatAda(availableDailyLovelace, 0)}
            </div>
          </div>
          <div>
            <span className="text-fg-muted">Last Execution Window End</span>
            <div className="mt-0.5 font-mono text-fg-primary">
              {vault.datum.last_execution_end_ms !== null
                ? formatUtcTimestamp(vault.datum.last_execution_end_ms)
                : "None (CreateVault)"}
            </div>
          </div>
        </div>

        {loweredBelowUsed && (
          <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              New daily budget is below today&apos;s already-consumed notional (
              {formatAda(vault.datum.lovelace_used)}). Per M01, counters are
              preserved and further SubmitRebalance calls will be blocked until
              the next UTC day.
            </span>
          </div>
        )}

        {errors.length > 0 && (
          <div
            role="alert"
            className="rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3 text-xs text-[var(--status-critical)]"
          >
            <ul className="list-disc pl-4 space-y-0.5">
              {errors.map((e) => (
                <li key={e.field}>{e.message}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
          <span className="text-[11px] text-fg-muted">
            Current UTC day #{vault.datum.budget_day} · Used:{" "}
            {formatAda(vault.datum.lovelace_used)} ({vault.datum.trades_used}/
            {vault.datum.policy.max_trades_per_day} trades)
          </span>
          <Button
            variant="primary"
            size="sm"
            disabled={isPending || errors.length > 0}
            onClick={handlePreviewUpdate}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Preview UpdatePolicy Payload (Demo)
          </Button>
        </div>

        {previewJson && (
          <div className="space-y-1.5">
            <Badge variant="demo">UNSIGNED DEMO PAYLOAD — NO TX SUBMITTED</Badge>
            <pre className="max-h-52 overflow-auto rounded-md border border-border-subtle bg-canvas p-3 font-mono text-[11px] text-fg-secondary">
              {previewJson}
            </pre>
          </div>
        )}
      </section>

      {/* Agent & Oracle Reference */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
            Agent Credential Scope
          </h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Authorization Status</dt>
              <dd>
                {vault.datum.agent ? (
                  <Badge variant="positive">Active</Badge>
                ) : (
                  <Badge variant="neutral">Revoked (None)</Badge>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Agent Key Hash</dt>
              <dd className="font-mono text-fg-primary">
                {vault.datum.agent
                  ? shortHash(vault.datum.agent.key, 10, 8)
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Valid Until (Exclusive)</dt>
              <dd className="font-mono text-fg-primary">
                {vault.datum.agent
                  ? formatUtcTimestamp(vault.datum.agent.valid_until_ms)
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Permitted Action</dt>
              <dd className="font-mono text-fg-secondary">
                SubmitRebalance ONLY
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-lg border border-border-subtle bg-surface p-5 space-y-3">
          <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg-primary">
            Pinned Oracle Reference
          </h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Directed Pair</dt>
              <dd className="font-mono text-fg-primary">
                {vault.offerAsset.ticker} ({vault.offerAsset.decimals}d) -&gt;{" "}
                {vault.askAsset.ticker} ({vault.askAsset.decimals}d)
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Feed NFT Policy</dt>
              <dd className="font-mono text-fg-primary">
                {shortHash(vault.datum.policy.oracle.policy, 10, 6)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Feed Script Hash</dt>
              <dd className="font-mono text-fg-primary">
                {shortHash(vault.datum.policy.oracle.script, 10, 6)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Updater Credential</dt>
              <dd className="font-mono text-fg-primary">
                {shortHash(vault.datum.policy.oracle.updater.hash, 10, 6)}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
