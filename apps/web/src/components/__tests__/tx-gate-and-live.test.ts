import { describe, expect, it } from "vitest";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { validateDiscoveredVaultUtxo } from "@/lib/domain/vault-validator";
import { LiveMandateAdapter } from "@/lib/adapters/live-adapter";
import { mandateAdapter } from "@/lib/adapters";
import type { RebalanceIntent } from "@/lib/types/m01";

describe("Fail-closed Transaction Capability Gate (ABI v2) & Live Adapter", () => {
  const idleVault = mandateAdapter.getVaultById("vault-ada-usdm-01")!;
  const pendingVault = mandateAdapter.getVaultById("vault-ada-iag-02")!;
  const revokedVault = mandateAdapter.getVaultById("vault-ada-snek-03")!;
  const nowMs = mandateAdapter.referenceNowMs;

  const idleIdentity = {
    threadNftPolicy: idleVault.threadNftPolicy,
    threadNftName: idleVault.threadNftName,
    vaultRef: idleVault.vaultRef,
  };

  const pendingIdentity = {
    threadNftPolicy: pendingVault.threadNftPolicy,
    threadNftName: pendingVault.threadNftName,
    vaultRef: pendingVault.vaultRef,
  };

  const revokedIdentity = {
    threadNftPolicy: revokedVault.threadNftPolicy,
    threadNftName: revokedVault.threadNftName,
    vaultRef: revokedVault.vaultRef,
  };

  const authenticatedOracle = {
    feedAuthenticated: true,
    observedAtMs: nowMs - 20_000,
    numerator: 163n,
    denominator: 250n,
    sequence: idleVault.oracleDatum.sequence,
  };

  const canonicalIntent: RebalanceIntent = {
    vault_ref: idleVault.vaultRef,
    expected_nonce: idleVault.datum.nonce,
    policy_version: idleVault.datum.policy_version,
    oracle_ref: { transaction_id: "oracle_tx_1", output_index: 0 },
    oracle_sequence: idleVault.oracleDatum.sequence,
    offer: idleVault.offerAsset.id,
    ask: idleVault.askAsset.id,
    offered_atoms: "120000000", // 120 tADA
    min_out_atoms: "77457600", // Exact M01 ceiling: 120 * 0.652 * 0.99 = 77.4576
    order_expires_at_ms: nowMs + 600_000,
    expires_at_ms: nowMs + 60_000,
  };

  it("unconditionally disables signTx and submitTx even when all ABI v3 prepare checks pass", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 3,
      nowMs,
      vaultDatum: idleVault.datum,
      vaultIdentity: idleIdentity,
      authenticatedOracle,
      proposalIntent: canonicalIntent,
      observationCount: 35,
    });

    expect(res.canPrepare).toBe(true);
    expect(res.canSign).toBe(false);
    expect(res.canSubmit).toBe(false);
    expect(res.signBlockReason.code).toBe("SIGNING_DISABLED_M05B");
    expect(res.submitBlockReason.code).toBe("SUBMISSION_DISABLED_M05B");
  });

  it("preserves M01/M02-C adversarial slippage vector: rejects 77,220,000 for 120 tADA @ 0.652 @ 100 bps", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 3,
      nowMs,
      vaultDatum: idleVault.datum,
      vaultIdentity: idleIdentity,
      authenticatedOracle,
      proposalIntent: {
        ...canonicalIntent,
        min_out_atoms: "77220000",
      },
      observationCount: 35,
    });

    expect(res.canPrepare).toBe(false);
    expect(res.prepareBlockReasons.map((r) => r.code)).toContain(
      "SLIPPAGE_THRESHOLD_BREACH"
    );
  });

  it("blocks on Mainnet, missing deployment, ABI v2 mismatch, nonce mismatch, expired proposal, stale oracle, and revoked agent", () => {
    const res = evaluateTxCapabilities({
      action: "SubmitRebalance",
      walletConnected: true,
      networkStatus: "MAINNET_BLOCKED",
      deploymentVerified: false,
      abiVersion: 2, // ABI v2 must be rejected under ABI v3
      nowMs,
      vaultDatum: revokedVault.datum,
      vaultIdentity: revokedIdentity,
      authenticatedOracle: {
        ...authenticatedOracle,
        observedAtMs: nowMs - 500_000,
      },
      proposalIntent: {
        ...canonicalIntent,
        expected_nonce: 999,
        policy_version: 999,
        expires_at_ms: nowMs - 1,
      },
      observationCount: 12,
    });

    const codes = res.prepareBlockReasons.map((r) => r.code);
    expect(res.canPrepare).toBe(false);
    expect(codes).toEqual(
      expect.arrayContaining([
        "MAINNET_BLOCKED",
        "VAULT_DEPLOYMENT_UNAVAILABLE",
        "ABI_INCOMPATIBLE",
        "AGENT_REVOKED",
        "INSUFFICIENT_HISTORY",
        "ORACLE_STALE",
        "NONCE_MISMATCH",
        "POLICY_VERSION_MISMATCH",
        "PROPOSAL_EXPIRED",
      ])
    );
  });

  it("enforces PendingRebalance locks and distinguishes RevokeAgent from escrow recovery", () => {
    const updateRes = evaluateTxCapabilities({
      action: "UpdatePolicy",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 3,
      nowMs,
      vaultDatum: pendingVault.datum,
      vaultIdentity: pendingIdentity,
      ownerAuthorized: true,
    });
    expect(updateRes.canPrepare).toBe(false);
    expect(updateRes.prepareBlockReasons.map((r) => r.code)).toContain(
      "PENDING_REBALANCE_LOCK"
    );

    const revokeRes = evaluateTxCapabilities({
      action: "RevokeAgent",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      deploymentVerified: true,
      abiVersion: 3,
      nowMs,
      vaultDatum: pendingVault.datum,
      vaultIdentity: pendingIdentity,
      ownerAuthorized: true,
    });
    expect(revokeRes.canPrepare).toBe(true);
    expect(revokeRes.escrowRecoveryNote).toMatch(/does NOT cancel or recover/i);
  });

  it("rejects discovered vault UTxOs with missing Thread NFT or ABI v2 datum", () => {
    const manifest = {
      network: "preprod" as const,
      abiVersion: 3 as const,
      vaultScriptAddress: "addr_test1w_example",
      threadNftPolicyId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    };

    const badUtxo = {
      txHash: "11".repeat(32),
      outputIndex: 0,
      address: manifest.vaultScriptAddress,
      assets: [{ unit: "lovelace", quantity: "5000000" }],
      inlineDatum: { version: 2 },
    };

    const check = validateDiscoveredVaultUtxo(badUtxo, manifest);
    expect(check.valid).toBe(false);
    expect(check.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(["THREAD_NFT_MISSING", "ABI_INCOMPATIBLE"])
    );
  });

  it("LiveMandateAdapter reports UNAVAILABLE when provider is offline and never substitutes mock vaults", async () => {
    const offlineFetch = (() =>
      Promise.reject(new Error("ECONNREFUSED"))) as unknown as typeof fetch;
    const adapter = new LiveMandateAdapter(offlineFetch);

    const net = await adapter.getNetworkStatus();
    expect(net.status).toBe("UNAVAILABLE");

    const vaults = await adapter.discoverVaults();
    expect(vaults.status).toBe("UNAVAILABLE");
    expect(vaults.vaults).toHaveLength(0);
    expect(vaults.deploymentVerified).toBe(false);
  });
});
