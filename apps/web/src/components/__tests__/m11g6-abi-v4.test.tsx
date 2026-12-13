import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DEMO_REFERENCE_NOW_MS, DEMO_VAULTS } from "@/lib/adapters/mock-data";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { MarketReadinessPanel } from "@/components/vault/market-readiness-panel";
import { AdversarialDemoPanel } from "@/components/vault/adversarial-demo-panel";
import { SecurityControls } from "@/components/vault/security-controls";

describe("M11-G.6 — ABI v4 tx-gate, Market Readiness & Adversarial Demo Mode", () => {
  const idleVault = DEMO_VAULTS[0];
  const pendingVault = DEMO_VAULTS[1];
  const nowMs = DEMO_REFERENCE_NOW_MS;

  const baseIdentity = {
    threadNftPolicy: idleVault.threadNftPolicy,
    threadNftName: idleVault.threadNftName,
    vaultRef: idleVault.vaultRef,
  };

  const baseOracle = {
    feedAuthenticated: true,
    updaterHash: idleVault.datum.policy.oracle.updater.hash,
    observedAtMs: nowMs - 15_000,
    numerator: 652n,
    denominator: 1000n,
    sequence: idleVault.oracleDatum.sequence,
  };

  const validProposal = {
    vault_ref: idleVault.vaultRef,
    expected_nonce: idleVault.datum.nonce,
    policy_version: idleVault.datum.policy_version,
    oracle_ref: { transaction_id: "oracle_ref_tx", output_index: 0 },
    oracle_sequence: baseOracle.sequence,
    offer: idleVault.datum.policy.oracle.offer,
    ask: idleVault.datum.policy.oracle.ask,
    offered_atoms: "120000000", // 120 tADA
    min_out_atoms: "77457600", // Exact M01 floor
    order_expires_at_ms: nowMs + 600_000,
    expires_at_ms: nowMs + 120_000,
  };

  it("blocks SubmitRebalance when batcher_fee_lovelace exceeds policy or global Settings cap", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 4,
      nowMs,
      vaultDatum: idleVault.datum,
      vaultIdentity: baseIdentity,
      authenticatedOracle: baseOracle,
      observationCount: 40,
      proposalIntent: validProposal,
      batcherFeeLovelace: 5_000_000n,
      globalMaxBatcherFeeLovelace: 3_000_000n,
      orderCanceller: {
        tag: "CancellerAdapter",
        adapter_script: idleVault.datum.policy.adapter_script,
      },
      marketState: "VERIFIED",
    });

    expect(res.canPrepare).toBe(false);
    expect(res.canSign).toBe(false);
    expect(res.canSubmit).toBe(false);
    expect(res.prepareBlockReasons.some((r) => r.code === "BATCHER_FEE_EXCEEDED")).toBe(true);
  });

  it("blocks SubmitRebalance when OrderCanceller attempts to assign agent_pkh", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 4,
      nowMs,
      vaultDatum: idleVault.datum,
      vaultIdentity: baseIdentity,
      authenticatedOracle: baseOracle,
      observationCount: 40,
      proposalIntent: validProposal,
      batcherFeeLovelace: 1_500_000n,
      orderCanceller: {
        tag: "CancellerAgent",
        agent_pkh: idleVault.datum.agent!.key,
      },
      marketState: "VERIFIED",
    });

    expect(res.canPrepare).toBe(false);
    expect(res.prepareBlockReasons.some((r) => r.code === "INVALID_ORDER_CANCELLER")).toBe(true);
  });

  it("blocks SubmitRebalance fail-closed when Market Readiness is BLOCKED, Mainnet, or nonce/expiry fails", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "MAINNET_BLOCKED",
      deploymentVerified: true,
      abiVersion: 4,
      nowMs,
      vaultDatum: idleVault.datum,
      vaultIdentity: baseIdentity,
      authenticatedOracle: baseOracle,
      observationCount: 40,
      proposalIntent: {
        ...validProposal,
        expected_nonce: idleVault.datum.nonce + 99,
        expires_at_ms: nowMs - 1000,
      },
      marketState: "BLOCKED",
    });

    expect(res.canPrepare).toBe(false);
    const codes = res.prepareBlockReasons.map((r) => r.code);
    expect(codes).toContain("MAINNET_BLOCKED");
    expect(codes).toContain("MARKET_BLOCKED");
    expect(codes).toContain("NONCE_MISMATCH");
    expect(codes).toContain("PROPOSAL_EXPIRED");
  });

  it("renders MarketReadinessPanel with BLOCKED, SYNTHETIC_FIXTURE, Execution Authorized: False, and CPMM Simulator label", () => {
    render(<MarketReadinessPanel />);
    expect(screen.getByText(/Market Integration Readiness · ABI v4/i)).toBeTruthy();
    expect(screen.getByText("BLOCKED")).toBeTruthy();
    expect(screen.getByText("SYNTHETIC_FIXTURE")).toBeTruthy();
    expect(screen.getAllByText(/Execution Authorized: False/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/CPMM Simulator \/ Yaci DevKit/i).length).toBeGreaterThan(0);
    expect(screen.getByText("MAINNET DISABLED")).toBeTruthy();
  });

  it("simulates all 3 compromised-agent attack vectors in AdversarialDemoPanel", () => {
    render(<AdversarialDemoPanel vault={idleVault} referenceNowMs={nowMs} />);

    // Default (a): M01 slippage vector
    expect(screen.getByText(/CODE: SLIPPAGE_THRESHOLD_BREACH/i)).toBeTruthy();

    // (b): Batcher fee + daily budget
    fireEvent.click(screen.getByRole("button", { name: /\(b\) Batcher Fee/i }));
    expect(screen.getByText(/CODE: BATCHER_FEE_EXCEEDED/i)).toBeTruthy();
    expect(screen.getByText(/CODE: DAILY_BUDGET_EXCEEDED/i)).toBeTruthy();

    // (c): Agent canceller hijack
    fireEvent.click(screen.getByRole("button", { name: /\(c\) Agent Canceller/i }));
    expect(screen.getByText(/CODE: INVALID_ORDER_CANCELLER/i)).toBeTruthy();
  });

  it("renders Settle Rebalance, Cancel Rebalance, Thread NFT retention, and RevokeAgent warning for PendingRebalance", () => {
    render(<SecurityControls vault={pendingVault} referenceNowMs={nowMs} />);
    expect(screen.getByRole("button", { name: /Settle Rebalance/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Cancel Rebalance/i })).toBeTruthy();
    expect(screen.getByText(/Retained in VaultValidator/i)).toBeTruthy();
    expect(
      screen.getByText(/does NOT automatically recover funds committed to pending external orders/i)
    ).toBeTruthy();
  });
});
