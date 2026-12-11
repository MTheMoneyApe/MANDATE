import { describe, expect, it } from "vitest";
import { AssetId, Serialization } from "@meshsdk/core-cst";
import {
  decodeCip30AddressHex,
  decodeCip30Balance,
  decodeCip30Utxo,
} from "@/lib/wallet/cbor";
import { verifyClaimedUtxoOnPreprod } from "@/lib/wallet/preprod-verify";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import { hashVaultPolicyV2 } from "@/lib/domain/abi-v2";
import {
  fetchBoundedQuantUpstream,
  MAX_QUANT_REQUEST_BYTES,
  MAX_QUANT_RESPONSE_BYTES,
  readBoundedRequestJson,
  validateProposalRequestPayload,
  validateUpstreamProposalPayload,
} from "@/lib/quant/server-guard";
import { mandateAdapter } from "@/lib/adapters";
import type { VaultPolicy } from "@/lib/types/m01";

describe("M05-B P0 Security Hardening — Adversarial Suite", () => {
  // -------------------------------------------------------------------------
  // P0-1: Maintained Cardano CBOR library (@meshsdk/core-cst)
  // -------------------------------------------------------------------------
  describe("P0-1: @meshsdk/core-cst CBOR decoding & rejection", () => {
    it("preserves BigInt above Number.MAX_SAFE_INTEGER and multi-asset quantities", () => {
      const hugeLovelace = 9007199254740999123n; // > 2^53 - 1
      const policyHex = "aa".repeat(28);
      const assetNameHex = "5553444d";
      const unit = `${policyHex}${assetNameHex}`;
      const multi = new Map<AssetId, bigint>([
        [AssetId(unit), 12345678901234567890n],
      ]);
      const val = new Serialization.Value(hugeLovelace, multi);
      const decoded = decodeCip30Balance(String(val.toCbor()));

      expect(decoded.lovelace).toBe(hugeLovelace.toString());
      expect(decoded.assets).toHaveLength(1);
      expect(decoded.assets[0].unit).toBe(unit);
      expect(decoded.assets[0].quantity).toBe("12345678901234567890");
    });

    it("rejects malformed hex, truncated CBOR, trailing garbage bytes, and invalid addresses", () => {
      expect(() => decodeCip30Balance("not-hex")).toThrow(/Malformed/i);
      expect(() => decodeCip30Balance("1a00e4")).toThrow(/Malformed/i);
      // Valid 15 ADA CBOR + trailing byte 0x00
      expect(() => decodeCip30Balance("1a00e4e1c000")).toThrow(/trailing bytes/i);
      expect(() => decodeCip30Utxo("8200")).toThrow(/Malformed/i);
      expect(() => decodeCip30AddressHex("deadbeef")).toThrow(/Malformed/i);
    });
  });

  // -------------------------------------------------------------------------
  // P0-2: Full unspent Preprod UTxO verification
  // -------------------------------------------------------------------------
  describe("P0-2: Full unspent Preprod UTxO verification", () => {
    const claimed = {
      txHash: "22".repeat(32),
      outputIndex: 1,
      addressBech32:
        "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw",
      lovelace: "15000000",
      assets: [
        {
          policyId: "aa".repeat(28),
          assetNameHex: "5553444d",
          unit: `${"aa".repeat(28)}5553444d`,
          quantity: "5000000",
        },
      ],
    };

    const mockFetchReturning = (status: number, body: unknown) =>
      (async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        })) as unknown as typeof fetch;

    it("accepts only when tx_hash, output_index, address, exact BigInt value, and unspent status all match", async () => {
      const res = await verifyClaimedUtxoOnPreprod({
        claimed,
        blockfrostKey: "preprod_test_key",
        fetchImpl: mockFetchReturning(200, [
          {
            tx_hash: claimed.txHash,
            output_index: claimed.outputIndex,
            address: claimed.addressBech32,
            amount: [
              { unit: "lovelace", quantity: "15000000" },
              { unit: claimed.assets[0].unit, quantity: "5000000" },
            ],
          },
        ]),
      });
      expect(res.verifiedOnPreprod).toBe(true);
      expect(res.status).toBe("LIVE");
    });

    it("rejects spent UTxO, mismatched output_index, mismatched address, or mismatched value", async () => {
      // Spent / missing from unspent address UTxOs
      const spent = await verifyClaimedUtxoOnPreprod({
        claimed,
        blockfrostKey: "k",
        fetchImpl: mockFetchReturning(200, []),
      });
      expect(spent.verifiedOnPreprod).toBe(false);

      // Mismatched output_index
      const wrongIndex = await verifyClaimedUtxoOnPreprod({
        claimed,
        blockfrostKey: "k",
        fetchImpl: mockFetchReturning(200, [
          {
            tx_hash: claimed.txHash,
            output_index: 0, // claimed 1
            address: claimed.addressBech32,
            amount: [{ unit: "lovelace", quantity: "15000000" }],
          },
        ]),
      });
      expect(wrongIndex.verifiedOnPreprod).toBe(false);

      // Mismatched value (missing native asset / wrong lovelace)
      const wrongValue = await verifyClaimedUtxoOnPreprod({
        claimed,
        blockfrostKey: "k",
        fetchImpl: mockFetchReturning(200, [
          {
            tx_hash: claimed.txHash,
            output_index: claimed.outputIndex,
            address: claimed.addressBech32,
            amount: [{ unit: "lovelace", quantity: "15000000" }], // missing USDM asset
          },
        ]),
      });
      expect(wrongValue.verifiedOnPreprod).toBe(false);
      expect(wrongValue.reason).toMatch(/value/i);

      // Mismatched address
      const wrongAddr = await verifyClaimedUtxoOnPreprod({
        claimed,
        blockfrostKey: "k",
        fetchImpl: mockFetchReturning(200, [
          {
            tx_hash: claimed.txHash,
            output_index: claimed.outputIndex,
            address: "addr_test1vrm9x2zsux7va6w892g38tvchnzahvcd9tykqf3ygnmwtaqyfg52x",
            amount: [
              { unit: "lovelace", quantity: "15000000" },
              { unit: claimed.assets[0].unit, quantity: "5000000" },
            ],
          },
        ]),
      });
      expect(wrongAddr.verifiedOnPreprod).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // P0-3: Fail-closed tx-gate mandatory checks (no optional bypasses)
  // -------------------------------------------------------------------------
  describe("P0-3: Fail-closed tx-gate blocks missing mandatory inputs", () => {
    const nowMs = mandateAdapter.referenceNowMs;
    const idleVault = mandateAdapter.getVaultById("vault-ada-usdm-01")!;

    it("blocks SubmitRebalance when datum, identity, proposal, authenticated oracle, or history are omitted", () => {
      const res = evaluateTxCapabilities({
        action: "SubmitRebalance",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 2,
        nowMs,
        // Deliberately omit vaultDatum, vaultIdentity, proposalIntent, authenticatedOracle, observationCount
      });

      const codes = res.prepareBlockReasons.map((r) => r.code);
      expect(res.canPrepare).toBe(false);
      expect(res.canSign).toBe(false);
      expect(res.canSubmit).toBe(false);
      expect(codes).toEqual(
        expect.arrayContaining([
          "VAULT_DATUM_MISSING",
          "VAULT_IDENTITY_MISSING",
          "PROPOSAL_MISSING",
          "ORACLE_UNAUTHENTICATED",
          "INSUFFICIENT_HISTORY",
        ])
      );
    });

    it("blocks owner admin actions when ownerAuthorized is omitted or false", () => {
      const res = evaluateTxCapabilities({
        action: "UpdatePolicy",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 2,
        nowMs,
        vaultDatum: idleVault.datum,
        vaultIdentity: {
          threadNftPolicy: idleVault.threadNftPolicy,
          threadNftName: idleVault.threadNftName,
          vaultRef: idleVault.vaultRef,
        },
        // ownerAuthorized omitted -> MUST block fail-closed
      });

      expect(res.canPrepare).toBe(false);
      expect(res.prepareBlockReasons.map((r) => r.code)).toContain(
        "OWNER_AUTHORIZATION_REQUIRED"
      );
    });

    it("enforces ABI v2 max_trade_bps and cooldown_ms", () => {
      const res = evaluateTxCapabilities({
        action: "SubmitRebalance",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 2,
        nowMs,
        vaultDatum: idleVault.datum,
        vaultIdentity: {
          threadNftPolicy: idleVault.threadNftPolicy,
          threadNftName: idleVault.threadNftName,
          vaultRef: idleVault.vaultRef,
        },
        authenticatedOracle: {
          feedAuthenticated: true,
          observedAtMs: nowMs - 10_000,
          numerator: 163n,
          denominator: 250n,
          sequence: idleVault.oracleDatum.sequence,
        },
        proposalIntent: {
          vault_ref: idleVault.vaultRef,
          expected_nonce: idleVault.datum.nonce,
          policy_version: idleVault.datum.policy_version,
          oracle_ref: { transaction_id: "33".repeat(32), output_index: 0 },
          oracle_sequence: idleVault.oracleDatum.sequence,
          offer: idleVault.offerAsset.id,
          ask: idleVault.askAsset.id,
          offered_atoms: "400000000", // 400 ADA > 25% of 1000 ADA capital
          min_out_atoms: "258192000",
          order_expires_at_ms: nowMs + 600_000,
          expires_at_ms: nowMs + 60_000,
        },
        observationCount: 40,
        vaultCapitalLovelace: 1_000_000_000n, // 1000 ADA
        lastRebalanceEndMs: nowMs - 10_000, // within 60_000ms cooldown
      });

      const codes = res.prepareBlockReasons.map((r) => r.code);
      expect(res.canPrepare).toBe(false);
      expect(codes).toEqual(
        expect.arrayContaining(["MAX_TRADE_BPS_EXCEEDED", "COOLDOWN_ACTIVE"])
      );
    });
  });

  // -------------------------------------------------------------------------
  // P0-4: Exact PR #6 ABI v2 reference PlutusData hash vector
  // -------------------------------------------------------------------------
  describe("P0-4: PR #6 ABI v2 PlutusData hash vector", () => {
    it("matches PR #6 (656883052e4188dd0bfd3d1e33092da93f7135fe) reference policy hash byte-for-byte", () => {
      const oracleKey = "22".repeat(28);
      const refPolicy: VaultPolicy = {
        oracle: {
          policy: oracleKey,
          name: "6f7261636c65",
          script: oracleKey,
          updater: { type: "VerificationKey", hash: oracleKey },
          offer: { policy: "", name: "" },
          ask: { policy: "44".repeat(28), name: "74657374" },
          offer_decimals: 6,
          ask_decimals: 6,
        },
        adapter_script: oracleKey,
        order_marker_policy: oracleKey,
        max_oracle_age_ms: 60_000,
        max_validity_ms: 10_000,
        max_order_lifetime_ms: 60_000,
        max_slippage_bps: 100,
        max_trades_per_day: 4,
        max_trade_lovelace: "10000000",
        max_daily_lovelace: "20000000",
        max_batcher_fee_lovelace: "1000000",
        max_order_deposit_lovelace: "2000000",
        min_vault_lovelace: "3000000",
        max_trade_bps: 2500,
        cooldown_ms: 60_000,
      };

      expect(hashVaultPolicyV2(refPolicy)).toBe(
        "cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4"
      );
    });
  });

  // -------------------------------------------------------------------------
  // P0-5: Quant proxy guardrails (size limit, timeout, client oracle rejection)
  // -------------------------------------------------------------------------
  describe("P0-5: Quant proxy request/response guardrails", () => {
    it("rejects oversized request payloads with HTTP 413", async () => {
      const oversized = JSON.stringify({
        vaultId: "v",
        pad: "x".repeat(MAX_QUANT_REQUEST_BYTES + 100),
      });
      const req = new Request("http://localhost/api/quant/proposals", {
        method: "POST",
        body: oversized,
        headers: { "Content-Type": "application/json" },
      });
      const res = await readBoundedRequestJson(req);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(413);
        expect(res.code).toBe("PAYLOAD_TOO_LARGE");
      }
    });

    it("rejects client-declared oracle data with HTTP 400 CLIENT_ORACLE_DATA_FORBIDDEN", async () => {
      const req = new Request("http://localhost/api/quant/proposals", {
        method: "POST",
        body: JSON.stringify({
          vaultId: "vault-1",
          oraclePrice: { numerator: "163", denominator: "250" },
        }),
        headers: { "Content-Type": "application/json" },
      });
      const res = await readBoundedRequestJson(req);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(400);
        expect(res.code).toBe("CLIENT_ORACLE_DATA_FORBIDDEN");
      }
    });

    it("rejects malformed proposal request parameters", () => {
      const bad = validateProposalRequestPayload({
        vaultId: "v1",
        vaultRef: { transaction_id: "not-hex", output_index: -1 },
        threadNftUnit: "short",
        expectedNonce: -2,
        policyVersion: 0,
      });
      expect(bad.ok).toBe(false);
    });

    it("rejects oversized upstream response (HTTP 502) and handles upstream timeout (HTTP 504)", async () => {
      const hugeUpstream = await fetchBoundedQuantUpstream({
        url: "http://quant.local/v1/proposals",
        method: "POST",
        body: {},
        fetchImpl: (async () =>
          new Response("x".repeat(MAX_QUANT_RESPONSE_BYTES + 10), {
            status: 200,
          })) as unknown as typeof fetch,
      });
      expect(hugeUpstream.ok).toBe(false);
      if (!hugeUpstream.ok) {
        expect(hugeUpstream.status).toBe(502);
        expect(hugeUpstream.code).toBe("QUANT_RESPONSE_TOO_LARGE");
      }

      const timeoutErr = new Error("aborted");
      timeoutErr.name = "TimeoutError";
      const timedOut = await fetchBoundedQuantUpstream({
        url: "http://quant.local/health",
        method: "GET",
        timeoutMs: 50,
        fetchImpl: (() => Promise.reject(timeoutErr)) as unknown as typeof fetch,
      });
      expect(timedOut.ok).toBe(false);
      if (!timedOut.ok) {
        expect(timedOut.status).toBe(504);
        expect(timedOut.code).toBe("QUANT_API_TIMEOUT");
      }
    });

    it("rejects upstream proposals missing advisoryOnly=true", () => {
      expect(
        validateUpstreamProposalPayload({
          abiVersion: "m04-v1",
          advisoryOnly: false,
          decision: "PROPOSE",
          observationCount: 40,
        })
      ).toBe(false);
    });
  });
});
