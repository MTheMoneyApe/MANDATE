import { describe, expect, it } from "vitest";
import { Address, HexBlob, Serialization } from "@meshsdk/core-cst";
import {
  deriveOrderMarkerName,
  hashEscrowDatum,
  PR9_ORDER_MARKER_VECTOR,
} from "@/lib/domain/abi-v3";
import { prepareVaultTransaction } from "@/lib/transactions/prepare";
import { mandateAdapter } from "@/lib/adapters";
import type { EscrowDatum } from "@/lib/types/escrow";

const TEST_VAULT_ADDR =
  "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw";
const TEST_ESCROW_ADDR =
  "addr_test1vrm9x2zsux7va6w892g38tvchnzahvcd9tykqf3ygnmwtaqyfg52x";
const TEST_PAYOUT_ADDR =
  "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw";

const VERIFIED_YACI_DEPLOYMENT = {
  abiVersion: 3 as const,
  vaultScriptHash: "aa".repeat(28),
  vaultScriptAddress: TEST_VAULT_ADDR,
  escrowScriptHash: "bb".repeat(28),
  escrowScriptAddress: TEST_ESCROW_ADDR,
  vaultReferenceScriptRef: {
    transaction_id: "99".repeat(32),
    output_index: 0,
  },
};

describe("M05-C Smart Vault Transaction Integration & M02-D Escrow ABI", () => {
  const idleVault = mandateAdapter.getVaultById("vault-ada-usdm-01")!;
  const pendingVault = mandateAdapter.getVaultById("vault-ada-iag-02")!;
  const nowMs = mandateAdapter.referenceNowMs;

  const idleDatumWithBech32Payout = {
    ...idleVault.datum,
    payout: TEST_PAYOUT_ADDR,
  };
  const pendingDatumWithBech32Payout = {
    ...pendingVault.datum,
    payout: TEST_PAYOUT_ADDR,
  };

  const idleIdentity = {
    threadNftPolicy: idleVault.threadNftPolicy,
    threadNftName: idleVault.threadNftName,
    vaultRef: { transaction_id: "11".repeat(32), output_index: 0 },
    vaultLovelace: "500000000", // 500 ADA
  };

  const pendingIdentity = {
    threadNftPolicy: pendingVault.threadNftPolicy,
    threadNftName: pendingVault.threadNftName,
    vaultRef: { transaction_id: "22".repeat(32), output_index: 0 },
    vaultLovelace: "42000000000",
  };

  const fundingUtxo = {
    txHash: "33".repeat(32),
    outputIndex: 0,
    addressBech32: TEST_PAYOUT_ADDR,
    lovelace: "20000000",
  };

  // -------------------------------------------------------------------------
  // GATE 1: Exact PR #9 M02-D order marker & EscrowDatum ABI vectors
  // -------------------------------------------------------------------------
  it("matches PR #9 (1abf0d16) Aiken/Mesh order marker derivation vector byte-for-byte", () => {
    const marker = deriveOrderMarkerName(
      { transaction_id: "55".repeat(32), output_index: 1 },
      0
    );
    expect(marker).toBe(PR9_ORDER_MARKER_VECTOR);
  });

  it("serializes and hashes M02-D EscrowDatum deterministically", () => {
    const escrowDatum: EscrowDatum = {
      source: idleIdentity.vaultRef,
      vault_policy: idleIdentity.threadNftPolicy,
      thread_name: idleIdentity.threadNftName,
      policy_version: idleDatumWithBech32Payout.policy_version,
      receiver: TEST_VAULT_ADDR,
      canceller: idleDatumWithBech32Payout.owner,
      offer: idleVault.offerAsset.id,
      ask: idleVault.askAsset.id,
      order: {
        marker_name: PR9_ORDER_MARKER_VECTOR,
        submitted_nonce: idleDatumWithBech32Payout.nonce,
        offered_atoms: "120000000",
        min_out_atoms: "77457600",
        oracle_sequence: idleVault.oracleDatum.sequence,
        expires_at_ms: nowMs + 600_000,
        batcher_fee_lovelace: "2000000",
        order_deposit_lovelace: "2000000",
      },
    };
    const hash = hashEscrowDatum(escrowDatum);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  // -------------------------------------------------------------------------
  // GATE 2: Admin / Lifecycle transaction preparation (8 actions)
  // -------------------------------------------------------------------------
  it("prepares real unsigned Cardano CBOR for CreateVault, Deposit, RegisterAgent, RotateAgent, UpdatePolicy, RevokeAgent, EmergencyWithdraw, and CloseVault in isolated Yaci mode", () => {
    const adminActions = [
      "CreateVault",
      "Deposit",
      "RegisterAgent",
      "RotateAgent",
      "UpdatePolicy",
      "RevokeAgent",
      "EmergencyWithdraw",
      "CloseVault",
    ] as const;

    for (const uiAction of adminActions) {
      const review = prepareVaultTransaction({
        uiAction,
        environment: "yaci-devnet",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
        isIsolatedYaciTestWallet: true,
        nowMs,
        vaultDatum: uiAction === "CreateVault" ? undefined : idleDatumWithBech32Payout,
        vaultIdentity: uiAction === "CreateVault" ? undefined : idleIdentity,
        fundingUtxo,
        ownerAuthorized: true,
        depositLovelace: "10000000",
      });

      expect(review.status).toBe("PREPARED_CBOR");
      expect(review.unsignedCborHex).toBeTruthy();
      expect(review.canSign).toBe(true); // isolated Yaci test wallet only
      expect(review.canSubmit).toBe(true);

      // Verify CBOR parses back cleanly with @meshsdk/core-cst
      const parsedTx = Serialization.Transaction.fromCbor(
        HexBlob(review.unsignedCborHex!)
      );
      expect(parsedTx.body().outputs().length).toBeGreaterThanOrEqual(1);
    }
  });

  // -------------------------------------------------------------------------
  // GATE 3: M02-D Escrow lifecycle (SubmitRebalance, SettleRebalance, CancelRebalance)
  // -------------------------------------------------------------------------
  it("prepares SubmitRebalance with real M02-D EscrowDatum, order marker, reference script, and Yaci test escrow disclaimer (NOT Minswap)", () => {
    const review = prepareVaultTransaction({
      uiAction: "SubmitRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs,
      vaultDatum: idleDatumWithBech32Payout,
      vaultIdentity: idleIdentity,
      fundingUtxo,
      authenticatedOracle: {
        feedAuthenticated: true,
        updaterHash: idleDatumWithBech32Payout.policy.oracle.updater.hash,
        oracleRef: { transaction_id: "77".repeat(32), output_index: 0 },
        observedAtMs: nowMs - 15_000,
        numerator: 163n,
        denominator: 250n,
        sequence: idleVault.oracleDatum.sequence,
      },
      proposalIntent: {
        vault_ref: idleIdentity.vaultRef,
        expected_nonce: idleDatumWithBech32Payout.nonce,
        policy_version: idleDatumWithBech32Payout.policy_version,
        oracle_ref: { transaction_id: "77".repeat(32), output_index: 0 },
        oracle_sequence: idleVault.oracleDatum.sequence,
        offer: idleVault.offerAsset.id,
        ask: idleVault.askAsset.id,
        offered_atoms: "120000000",
        min_out_atoms: "77457600",
        order_expires_at_ms: nowMs + 600_000,
        expires_at_ms: nowMs + 60_000,
      },
      observationCount: 42,
      offeredInventoryLovelace: 500_000_000n,
    });

    expect(review.status).toBe("PREPARED_CBOR");
    expect(review.escrowAdapterKind).toBe("YACI_TEST_ESCROW");
    expect(review.escrowDisclaimer).toMatch(/NOT Minswap/i);
    expect(review.escrowDatumPreview).not.toBeNull();
    expect(review.orderMarkerUnit).toContain(VERIFIED_YACI_DEPLOYMENT.escrowScriptHash);
    expect(review.referenceInputs).toHaveLength(2); // vault reference script + oracle ref
    expect(review.outputs).toHaveLength(2); // vault continuation + escrow open
    expect(Address.fromBech32(review.outputs[1].address).toBech32()).toBe(
      TEST_ESCROW_ADDR
    );
  });

  it("prepares SettleRebalance before deadline and blocks SettleRebalance after deadline or below min_out_atoms", () => {
    const escrowRef = { transaction_id: "88".repeat(32), output_index: 1 };
    const order =
      pendingDatumWithBech32Payout.status.tag === "PendingRebalance"
        ? pendingDatumWithBech32Payout.status.order
        : null;
    expect(order).not.toBeNull();

    const okSettle = prepareVaultTransaction({
      uiAction: "SettleRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs,
      vaultDatum: pendingDatumWithBech32Payout,
      vaultIdentity: pendingIdentity,
      escrowRef,
      settlementAskAtoms: order!.min_out_atoms,
    });
    expect(okSettle.status).toBe("PREPARED_CBOR");
    expect(okSettle.escrowAdapterKind).toBe("YACI_TEST_ESCROW");

    // Expired order deadline -> MUST block SettleRebalance
    const expiredSettle = prepareVaultTransaction({
      uiAction: "SettleRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs: order!.expires_at_ms + 1_000,
      vaultDatum: pendingDatumWithBech32Payout,
      vaultIdentity: pendingIdentity,
      escrowRef,
      settlementAskAtoms: order!.min_out_atoms,
    });
    expect(expiredSettle.status).toBe("BLOCKED");
    expect(expiredSettle.blockReasons.map((r) => r.code)).toContain(
      "PROPOSAL_EXPIRED"
    );

    // Below min_out_atoms -> MUST block SettleRebalance
    const shortSettle = prepareVaultTransaction({
      uiAction: "SettleRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs,
      vaultDatum: pendingDatumWithBech32Payout,
      vaultIdentity: pendingIdentity,
      escrowRef,
      settlementAskAtoms: (BigInt(order!.min_out_atoms) - 1n).toString(),
    });
    expect(shortSettle.status).toBe("BLOCKED");
    expect(shortSettle.blockReasons.map((r) => r.code)).toContain(
      "SLIPPAGE_THRESHOLD_BREACH"
    );
  });

  it("enforces CancelRebalance authority: owner before deadline, anyone after deadline", () => {
    const escrowRef = { transaction_id: "88".repeat(32), output_index: 1 };
    const order =
      pendingDatumWithBech32Payout.status.tag === "PendingRebalance"
        ? pendingDatumWithBech32Payout.status.order
        : null;

    // Non-owner before deadline -> BLOCKED
    const earlyNonOwner = prepareVaultTransaction({
      uiAction: "CancelRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs,
      vaultDatum: pendingDatumWithBech32Payout,
      vaultIdentity: pendingIdentity,
      escrowRef,
      ownerAuthorized: false,
    });
    expect(earlyNonOwner.status).toBe("BLOCKED");
    expect(earlyNonOwner.blockReasons.map((r) => r.code)).toContain(
      "OWNER_AUTHORIZATION_REQUIRED"
    );

    // Non-owner AFTER deadline -> ALLOWED to prepare refund
    const postDeadline = prepareVaultTransaction({
      uiAction: "CancelRebalance",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true,
      nowMs: order!.expires_at_ms + 1_000,
      vaultDatum: pendingDatumWithBech32Payout,
      vaultIdentity: pendingIdentity,
      escrowRef,
      ownerAuthorized: false,
    });
    expect(postDeadline.status).toBe("PREPARED_CBOR");
  });

  // -------------------------------------------------------------------------
  // GATE 4: UNAVAILABLE when deployment missing & unconditional Preprod/Mainnet locks
  // -------------------------------------------------------------------------
  it("returns UNAVAILABLE without inventing script hashes or CBOR when verifiedDeployment is absent", () => {
    const res = prepareVaultTransaction({
      uiAction: "Deposit",
      environment: "preprod",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: null,
      nowMs,
      vaultDatum: idleDatumWithBech32Payout,
      vaultIdentity: idleIdentity,
    });

    expect(res.status).toBe("UNAVAILABLE");
    expect(res.statusCode).toBe("VAULT_DEPLOYMENT_UNAVAILABLE");
    expect(res.scriptHash).toBeNull();
    expect(res.unsignedCborHex).toBeNull();
    expect(res.canSign).toBe(false);
    expect(res.canSubmit).toBe(false);
  });

  it("keeps canSign=false and canSubmit=false unconditionally on Preprod and Mainnet even with a deployment", () => {
    const preprod = prepareVaultTransaction({
      uiAction: "Deposit",
      environment: "preprod",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      isIsolatedYaciTestWallet: true, // even if mistakenly passed true!
      nowMs,
      vaultDatum: idleDatumWithBech32Payout,
      vaultIdentity: idleIdentity,
      fundingUtxo,
      depositLovelace: "5000000",
    });

    expect(preprod.canSign).toBe(false);
    expect(preprod.canSubmit).toBe(false);

    const mainnet = prepareVaultTransaction({
      uiAction: "Deposit",
      environment: "mainnet",
      walletConnected: true,
      networkStatus: "MAINNET_BLOCKED",
      verifiedDeployment: VERIFIED_YACI_DEPLOYMENT,
      nowMs,
      vaultDatum: idleDatumWithBech32Payout,
      vaultIdentity: idleIdentity,
    });
    expect(mainnet.status).toBe("BLOCKED");
    expect(mainnet.canSign).toBe(false);
    expect(mainnet.canSubmit).toBe(false);
  });
});
