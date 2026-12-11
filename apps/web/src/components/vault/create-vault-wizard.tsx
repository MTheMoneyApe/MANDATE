"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Shield,
  Wallet,
} from "lucide-react";
import { DEMO_ASSETS, DEMO_REFERENCE_NOW_MS, walletAdapter } from "@/lib/adapters";
import { validateVaultPolicy } from "@/lib/domain/policy-math";
import type { ConnectedWalletState, SupportedWalletId } from "@/lib/types/wallet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn, shortHash } from "@/lib/utils";

const STEPS = [
  { id: 1, title: "Connect Wallet" },
  { id: 2, title: "Select Assets" },
  { id: 3, title: "Financial Policies" },
  { id: 4, title: "Agent Permissions" },
  { id: 5, title: "Review" },
  { id: 6, title: "Create Vault" },
] as const;

type QuoteAssetKey = "USDM" | "IAG" | "SNEK";

export function CreateVaultWizard() {
  const [step, setStep] = useState<number>(1);
  const [wallet, setWallet] = useState<ConnectedWalletState>({
    mode: "disconnected",
    walletId: null,
    walletName: null,
    address: null,
    paymentKeyHash: null,
    networkLabel: "DEMO SANDBOX (NO CHAIN CONNECTION)",
  });

  // Step 2: Assets
  const [vaultName, setVaultName] = useState("Treasury Rebalance · ADA / USDM");
  const [quoteAsset, setQuoteAsset] = useState<QuoteAssetKey>("USDM");
  const [initialAdaDeposit, setInitialAdaDeposit] = useState("10000");
  const [payoutAddress, setPayoutAddress] = useState(
    "addr_test1qzm8d3k9w2p7x4n6r5t8v1y0z3c5m7j9k2l4p6q8r0s2t4u6v8w0x2y4z6"
  );

  // Step 3: Financial Policies
  const [maxSlippageBps, setMaxSlippageBps] = useState(100);
  const [maxTradesPerDay, setMaxTradesPerDay] = useState(4);
  const [maxTradeAda, setMaxTradeAda] = useState(5000);
  const [maxDailyAda, setMaxDailyAda] = useState(15000);
  const [maxOracleAgeSec, setMaxOracleAgeSec] = useState(120);
  const [maxOrderLifetimeMin, setMaxOrderLifetimeMin] = useState(20);

  // Step 4: Agent Permissions
  const [enableAgent, setEnableAgent] = useState(true);
  const [agentKeyHash, setAgentKeyHash] = useState(
    "5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f607"
  );
  const [agentDurationDays, setAgentDurationDays] = useState(14);

  // Step 6: Demo preview output
  const [createdPreview, setCreatedPreview] = useState<string | null>(null);

  const wallets = walletAdapter.listAvailableWallets();

  const policyErrors = useMemo(() => {
    return validateVaultPolicy({
      maxSlippageBps,
      maxTradesPerDay,
      maxTradeLovelace: BigInt(Math.max(0, Math.floor(maxTradeAda))) * 1_000_000n,
      maxDailyLovelace: BigInt(Math.max(0, Math.floor(maxDailyAda))) * 1_000_000n,
      maxOracleAgeMs: maxOracleAgeSec * 1000,
      maxOrderLifetimeMs: maxOrderLifetimeMin * 60_000,
      maxBatcherFeeLovelace: 2_000_000n,
      maxOrderDepositLovelace: 2_000_000n,
      minVaultLovelace: 5_000_000n,
    });
  }, [
    maxSlippageBps,
    maxTradesPerDay,
    maxTradeAda,
    maxDailyAda,
    maxOracleAgeSec,
    maxOrderLifetimeMin,
  ]);

  const ownerMatchesAgent =
    enableAgent &&
    wallet.paymentKeyHash !== null &&
    agentKeyHash.trim().toLowerCase() === wallet.paymentKeyHash.toLowerCase();

  const handleConnectDemo = async (id: SupportedWalletId) => {
    const connected = await walletAdapter.connectDemoWallet(id);
    setWallet(connected);
  };

  const handleGenerateVaultPreview = () => {
    const ask = DEMO_ASSETS[quoteAsset];
    const preview = walletAdapter.buildUnsignedPreview("CreateVault", {
      vault_name: vaultName,
      datum: {
        version: 3,
        owner: {
          type: "VerificationKey",
          hash: wallet.paymentKeyHash,
        },
        payout: payoutAddress,
        policy: {
          offer: DEMO_ASSETS.ADA.id,
          ask: ask.id,
          offer_decimals: 6,
          ask_decimals: ask.decimals,
          max_slippage_bps: maxSlippageBps,
          max_trades_per_day: maxTradesPerDay,
          max_trade_lovelace: (BigInt(maxTradeAda) * 1_000_000n).toString(),
          max_daily_lovelace: (BigInt(maxDailyAda) * 1_000_000n).toString(),
          max_oracle_age_ms: maxOracleAgeSec * 1000,
          max_order_lifetime_ms: maxOrderLifetimeMin * 60_000,
          max_batcher_fee_lovelace: "2000000",
          max_order_deposit_lovelace: "2000000",
          min_vault_lovelace: "5000000",
          max_trade_bps: 2500,
          cooldown_ms: 60_000,
        },
        policy_version: 0,
        agent: enableAgent
          ? {
              type: "AgentKey",
              key: agentKeyHash.trim(),
              valid_until_ms:
                DEMO_REFERENCE_NOW_MS + agentDurationDays * 86_400_000,
            }
          : null,
        nonce: 0,
        trades_used: 0,
        lovelace_used: "0",
        status: { tag: "Idle" },
        last_execution_end_ms: null,
      },
      initial_deposit_lovelace: (
        BigInt(Math.max(5, Math.floor(Number(initialAdaDeposit) || 0))) *
        1_000_000n
      ).toString(),
    });
    setCreatedPreview(JSON.stringify(preview, null, 2));
    setStep(6);
  };

  const canProceed = () => {
    if (step === 1) return wallet.mode === "demo";
    if (step === 2) return vaultName.trim().length > 0 && payoutAddress.trim().length > 10;
    if (step === 3) return policyErrors.length === 0;
    if (step === 4) {
      if (!enableAgent) return true;
      return agentKeyHash.trim().length >= 16 && !ownerMatchesAgent;
    }
    return true;
  };

  return (
    <div className="space-y-6">
      {/* Stepper */}
      <nav aria-label="Vault creation progress">
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {STEPS.map((item) => {
            const done = step > item.id;
            const current = step === item.id;
            return (
              <li
                key={item.id}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md border px-3 py-2 text-xs transition-colors",
                  current
                    ? "border-accent bg-surface font-medium text-fg-primary"
                    : done
                      ? "border-border-subtle bg-subtle/60 text-fg-secondary"
                      : "border-border-subtle bg-canvas text-fg-muted"
                )}
              >
                <span
                  className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px]",
                    current
                      ? "bg-accent text-accent-fg"
                      : done
                        ? "bg-[var(--status-positive-bg)] text-[var(--status-positive)]"
                        : "bg-subtle text-fg-muted"
                  )}
                >
                  {done ? <Check className="h-3 w-3" aria-hidden="true" /> : item.id}
                </span>
                <span className="truncate">{item.title}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step Content */}
      <div className="rounded-lg border border-border-subtle bg-surface p-5 sm:p-6">
        {step === 1 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                  1. Connect Wallet (Demo Flow)
                </h2>
                <p className="mt-1 text-xs text-fg-secondary">
                  Select a simulated CIP-30 wallet to populate a sample owner
                  VerificationKeyHash. No browser wallet extension is invoked
                  and no signature is requested.
                </p>
              </div>
              <Badge variant="demo">DEMO FLOW · NO LIVE SIGNING</Badge>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {wallets.map((w) => {
                const selected = wallet.walletId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => handleConnectDemo(w.id)}
                    className={cn(
                      "flex flex-col items-start gap-2 rounded-md border p-4 text-left transition-colors cursor-pointer",
                      selected
                        ? "border-accent bg-subtle"
                        : "border-border-subtle bg-canvas hover:border-border-strong"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="flex items-center gap-2 text-sm font-medium text-fg-primary">
                        <Wallet className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                        {w.name}
                      </span>
                      <Badge variant={selected ? "positive" : "demo"}>
                        {selected ? "Demo Connected" : "Demo Only"}
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-fg-muted">
                      CIP-30 interface placeholder
                    </span>
                  </button>
                );
              })}
            </div>

            {wallet.mode === "demo" && (
              <div className="rounded-md border border-border-subtle bg-subtle p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-fg-muted">Active Demo Session</span>
                  <span className="font-mono text-[var(--status-warning)]">
                    {wallet.networkLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-fg-muted">Owner Key Hash</span>
                  <span className="font-mono text-fg-primary">
                    {shortHash(wallet.paymentKeyHash ?? "", 12, 8)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                2. Select Assets &amp; Immutable Payout
              </h2>
              <p className="mt-1 text-xs text-fg-secondary">
                M01 P0 supports one directed spot pair per vault with one ADA
                leg. Owner and payout destination are immutable from CreateVault
                until CloseVault.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">Vault Label</span>
                <input
                  type="text"
                  value={vaultName}
                  onChange={(e) => setVaultName(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Directed Pair (Offer -&gt; Ask)
                </span>
                <select
                  value={quoteAsset}
                  onChange={(e) => setQuoteAsset(e.target.value as QuoteAssetKey)}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 text-sm text-fg-primary"
                >
                  <option value="USDM">ADA (6 dec) -&gt; USDM (6 dec)</option>
                  <option value="IAG">ADA (6 dec) -&gt; IAG (6 dec)</option>
                  <option value="SNEK">ADA (6 dec) -&gt; SNEK (0 dec)</option>
                </select>
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Initial Deposit (ADA · Demo Fixture)
                </span>
                <input
                  type="number"
                  min={5}
                  value={initialAdaDeposit}
                  onChange={(e) => setInitialAdaDeposit(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Immutable Payout Address
                </span>
                <input
                  type="text"
                  value={payoutAddress}
                  onChange={(e) => setPayoutAddress(e.target.value)}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-xs text-fg-primary"
                />
              </label>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                3. Define Financial Policies
              </h2>
              <p className="mt-1 text-xs text-fg-secondary">
                All bounds are enforced on-chain by Cardano Plutus V3. Slippage
                is strictly below 10,000 bps and daily capital budget must cover
                per-order limits.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Max Slippage (bps)
                </span>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={maxSlippageBps}
                  onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
                <span className="text-[11px] text-fg-muted">
                  {(maxSlippageBps / 100).toFixed(2)}% net output tolerance
                </span>
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Max Trade Notional (ADA)
                </span>
                <input
                  type="number"
                  min={1}
                  value={maxTradeAda}
                  onChange={(e) => setMaxTradeAda(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Daily Capital Budget (ADA)
                </span>
                <input
                  type="number"
                  min={1}
                  value={maxDailyAda}
                  onChange={(e) => setMaxDailyAda(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Max Trades / UTC Day
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxTradesPerDay}
                  onChange={(e) => setMaxTradesPerDay(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Max Oracle Age (seconds)
                </span>
                <input
                  type="number"
                  min={10}
                  value={maxOracleAgeSec}
                  onChange={(e) => setMaxOracleAgeSec(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-fg-primary">
                  Max Order Lifetime (minutes)
                </span>
                <input
                  type="number"
                  min={1}
                  value={maxOrderLifetimeMin}
                  onChange={(e) => setMaxOrderLifetimeMin(Number(e.target.value))}
                  className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </label>
            </div>

            {policyErrors.length > 0 && (
              <div
                role="alert"
                className="rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3.5 text-xs text-[var(--status-critical)] space-y-1"
              >
                <div className="font-semibold">Policy validation failed:</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {policyErrors.map((err) => (
                    <li key={err.field}>{err.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                4. Configure Agent Permissions
              </h2>
              <p className="mt-1 text-xs text-fg-secondary">
                An authorized agent can only sign{" "}
                <code className="font-mono">SubmitRebalance</code> within your
                policy bounds. M01 P0 requires Owner key and Agent key to be
                distinct.
              </p>
            </div>

            <label className="flex items-center gap-2.5 text-xs font-medium text-fg-primary cursor-pointer">
              <input
                type="checkbox"
                checked={enableAgent}
                onChange={(e) => setEnableAgent(e.target.checked)}
                className="h-4 w-4 rounded border-border-strong"
              />
              Authorize an autonomous execution agent at creation
            </label>

            {enableAgent ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-fg-primary">
                    Agent VerificationKeyHash
                  </span>
                  <input
                    type="text"
                    value={agentKeyHash}
                    onChange={(e) => setAgentKeyHash(e.target.value)}
                    className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-xs text-fg-primary"
                  />
                </label>

                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-fg-primary">
                    Authorization Window (days)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={agentDurationDays}
                    onChange={(e) => setAgentDurationDays(Number(e.target.value))}
                    className="w-full rounded-md border border-border-strong bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                  />
                </label>
              </div>
            ) : (
              <div className="rounded-md border border-border-subtle bg-subtle p-3.5 text-xs text-fg-secondary">
                Vault will initialize with{" "}
                <code className="font-mono">agent = None</code>. You can assign
                an agent later via <code className="font-mono">UpdatePolicy</code>{" "}
                while the vault is Idle.
              </div>
            )}

            {ownerMatchesAgent && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3 text-xs text-[var(--status-critical)]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                M01 P0 invariant: Owner key and Agent key cannot be identical.
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                  5. Review Vault Configuration
                </h2>
                <p className="mt-1 text-xs text-fg-secondary">
                  Verify all immutable and policy-bounded fields before
                  generating the demo CreateVault preview.
                </p>
              </div>
              <Badge variant="demo">NO BLOCKCHAIN WRITE</Badge>
            </div>

            <dl className="grid grid-cols-1 gap-4 rounded-md border border-border-subtle bg-canvas p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-fg-muted">Vault Name</dt>
                <dd className="mt-0.5 font-medium text-fg-primary">{vaultName}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Directed Spot Pair</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  ADA -&gt; {quoteAsset}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Initial Deposit (Demo)</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {Number(initialAdaDeposit).toLocaleString("en-US")} ADA
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Max Slippage</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {maxSlippageBps} bps ({(maxSlippageBps / 100).toFixed(2)}%)
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Daily Capital Budget</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {maxDailyAda.toLocaleString("en-US")} ADA / {maxTradesPerDay}{" "}
                  trades
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Agent Authorization</dt>
                <dd className="mt-0.5 font-mono text-fg-primary">
                  {enableAgent
                    ? `${shortHash(agentKeyHash)} (${agentDurationDays}d)`
                    : "None (Owner only)"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-fg-muted">Immutable Payout Address</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-primary">
                  {payoutAddress}
                </dd>
              </div>
            </dl>

            <div className="flex items-start gap-2.5 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning)]">
              <Shield className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Continuing generates an unsigned local M01 VaultDatum preview
                only. No real CIP-30 signature or Cardano transaction is
                created.
              </span>
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="h-5 w-5 text-[var(--status-positive)]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold tracking-[-0.02em] text-fg-primary">
                  6. Demo Vault Payload Assembled
                </h2>
              </div>
              <Badge variant="demo">DEMO PREVIEW · NOT BROADCAST</Badge>
            </div>

            <p className="text-xs leading-relaxed text-fg-secondary">
              This is a local M01 <code className="font-mono">CreateVault</code>{" "}
              payload preview prepared for future MeshJS + CIP-30 integration.
              No transaction was signed or submitted to Cardano.
            </p>

            <pre className="max-h-72 overflow-auto rounded-md border border-border-subtle bg-canvas p-4 font-mono text-[11px] leading-relaxed text-fg-secondary">
              {createdPreview}
            </pre>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/app"
                className="inline-flex h-9 items-center gap-2 rounded-md bg-accent px-4 text-xs font-medium text-accent-fg hover:opacity-90"
              >
                Return to Overview
              </Link>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCreatedPreview(null);
                  setStep(1);
                }}
              >
                Start Another Demo Flow
              </Button>
            </div>
          </div>
        )}

        {/* Footer Controls */}
        {step < 6 && (
          <div className="mt-6 flex items-center justify-between border-t border-border-subtle pt-4">
            <Button
              variant="ghost"
              size="sm"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </Button>

            {step < 5 ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!canProceed()}
                onClick={() => setStep((s) => Math.min(5, s + 1))}
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={handleGenerateVaultPreview}
              >
                Generate Demo Vault Preview
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
