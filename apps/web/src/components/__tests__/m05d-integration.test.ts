import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  M03_DEX_STATUS,
  quoteSimulatedSwap,
  simulatedSwap,
} from "@/lib/domain/simulated-dex";
import { loadCompiledBlueprint } from "@/lib/transactions/blueprint";
import {
  getMeshBuilderContract,
  prepareVaultTransaction,
} from "@/lib/transactions/prepare";
import { POST as prepareRoutePost } from "@/app/api/transactions/prepare/route";
import type { MandateUiAction } from "@/lib/transactions/types";

const TEST_VAULT_ADDR =
  "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw";
const TEST_ESCROW_ADDR =
  "addr_test1vrm9x2zsux7va6w892g38tvchnzahvcd9tykqf3ygnmwtaqyfg52x";
const TEST_PAYOUT_ADDR =
  "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw";

const VERIFIED_DEPLOYMENT = {
  abiVersion: 3 as const,
  vaultScriptHash: "aa".repeat(28),
  vaultScriptAddress: TEST_VAULT_ADDR,
  escrowScriptHash: "bb".repeat(28),
  escrowScriptAddress: TEST_ESCROW_ADDR,
};

const FUNDING_UTXO = {
  txHash: "33".repeat(32),
  outputIndex: 0,
  addressBech32: TEST_PAYOUT_ADDR,
  lovelace: "20000000",
};

describe("M05-D Integration: M03 CPMM (SIMULATED DEX), CIP-57 Blueprint & Preprod/Mainnet Locks", () => {
  // -------------------------------------------------------------------------
  // 1. M03-A CPMM (SIMULATED DEX) math & adversarial checks
  // -------------------------------------------------------------------------
  it("computes exact M03-A CPMM swap output matching off-chain/src/vault/simulated-dex.ts", () => {
    const reserveIn = 10_000_000_000n; // 10,000 ADA
    const reserveOut = 6_520_000_000n; // 6,520 USDM
    const offered = 120_000_000n; // 120 ADA
    const feeBps = 30n; // 0.30%
    const effective = offered * (10_000n - feeBps);
    const expectedReceived =
      (reserveOut * effective) / (reserveIn * 10_000n + effective);

    const res = simulatedSwap(reserveIn, reserveOut, offered, 1n, feeBps);
    expect(res.received).toBe(expectedReceived);
    expect(res.nextIn).toBe(reserveIn + offered); // fee kept in reserve
    expect(res.nextOut).toBe(reserveOut - expectedReceived);
  });

  it("rejects adversarial CPMM inputs (zero/negative reserves, fee >= 10000 bps, output below minimum)", () => {
    expect(() => simulatedSwap(0n, 1000n, 100n, 1n, 30n)).toThrow();
    expect(() => simulatedSwap(1000n, -1n, 100n, 1n, 30n)).toThrow();
    expect(() => simulatedSwap(1000n, 1000n, 0n, 1n, 30n)).toThrow();
    expect(() => simulatedSwap(1000n, 1000n, 100n, 1n, 10_000n)).toThrow();
    expect(() => simulatedSwap(1000n, 1000n, 100n, 1n, -1n)).toThrow();
    // Slippage breach: minimum higher than received
    expect(() =>
      simulatedSwap(10_000_000_000n, 6_520_000_000n, 120_000_000n, 999_000_000n, 30n)
    ).toThrow(/below minimum/);
  });

  it("labels M03 CPMM quotes explicitly as SIMULATED DEX with Minswap V2 NO-GO", () => {
    expect(M03_DEX_STATUS.activeAdapter).toBe("SIMULATED DEX");
    expect(M03_DEX_STATUS.minswapV2Status).toBe("NO-GO");
    expect(M03_DEX_STATUS.defaultFeeBps).toBe(30n);

    const okQuote = quoteSimulatedSwap({
      reserveIn: 10_000_000_000n,
      reserveOut: 6_520_000_000n,
      offered: 120_000_000n,
      minimum: 70_000_000n,
    });
    expect(okQuote.ok).toBe(true);
    expect(okQuote.adapter).toBe("SIMULATED DEX");
    expect(okQuote.minswapV2Status).toBe("NO-GO");

    const failQuote = quoteSimulatedSwap({
      reserveIn: 10_000_000_000n,
      reserveOut: 6_520_000_000n,
      offered: 120_000_000n,
      minimum: 999_000_000n,
    });
    expect(failQuote.ok).toBe(false);
    expect(failQuote.adapter).toBe("SIMULATED DEX");
    expect(failQuote.minswapV2Status).toBe("NO-GO");
  });

  // -------------------------------------------------------------------------
  // 2. CIP-57 Blueprint loader graceful degradation & validation
  // -------------------------------------------------------------------------
  it("degrades gracefully when blueprint/plutus.json is missing or malformed", () => {
    const missing = loadCompiledBlueprint("/nonexistent/path/plutus.json");
    expect(missing.available).toBe(false);
    expect(missing.reason).toContain("BLUEPRINT_UNAVAILABLE");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mandate-bp-"));
    try {
      const badPath = path.join(tmpDir, "bad.json");
      fs.writeFileSync(badPath, "{not-valid-json");
      expect(loadCompiledBlueprint(badPath).available).toBe(false);

      const validPath = path.join(tmpDir, "plutus.json");
      fs.writeFileSync(
        validPath,
        JSON.stringify({
          preamble: { plutusVersion: "v3" },
          validators: [
            {
              title: "vault.vault.mint",
              hash: "aa".repeat(28),
              compiledCode: "590100",
            },
            {
              title: "test_escrow.test_escrow.mint",
              hash: "bb".repeat(28),
              compiledCode: "590200",
            },
          ],
        })
      );
      const valid = loadCompiledBlueprint(validPath);
      expect(valid.available).toBe(true);
      expect(valid.vaultValidator?.hash).toBe("aa".repeat(28));
      expect(valid.escrowValidator?.hash).toBe("bb".repeat(28));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // 3. Blueprint-backed preparation & never presenting fixture CBOR
  // -------------------------------------------------------------------------
  it("returns explicit UNAVAILABLE (BLUEPRINT_UNAVAILABLE) and null CBOR when blueprint is unverified", () => {
    const review = prepareVaultTransaction({
      uiAction: "CreateVault",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_DEPLOYMENT,
      blueprintVerified: false,
      isIsolatedYaciTestWallet: true,
      nowMs: Date.now(),
      fundingUtxo: FUNDING_UTXO,
    });

    expect(review.status).toBe("UNAVAILABLE");
    expect(review.statusCode).toBe("BLUEPRINT_UNAVAILABLE");
    expect(review.blueprintVerified).toBe(false);
    expect(review.unsignedCborHex).toBeNull();
    expect(review.canSign).toBe(false);
    expect(review.canSubmit).toBe(false);
  });

  it("POST /api/transactions/prepare returns UNAVAILABLE when blueprint/plutus.json is absent", async () => {
    const req = new Request("http://localhost:3000/api/transactions/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uiAction: "SettleRebalance",
        environment: "yaci-devnet",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        isIsolatedYaciTestWallet: true,
      }),
    });

    const res = await prepareRoutePost(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      status: string;
      statusCode: string;
      unsignedCborHex: string | null;
      canSign: boolean;
      canSubmit: boolean;
      dexAdapterLabel: string | null;
      meshBuilderContract: { method: string };
    };
    expect(data.status).toBe("UNAVAILABLE");
    expect(data.unsignedCborHex).toBeNull();
    expect(data.canSign).toBe(false);
    expect(data.canSubmit).toBe(false);
    expect(data.dexAdapterLabel).toBe("SIMULATED DEX");
    expect(data.meshBuilderContract.method).toBe(
      "VaultLifecycleBuilders.settleSimulated"
    );
  });

  // -------------------------------------------------------------------------
  // 4. Preprod & Mainnet signing/submission locks (adversarial)
  // -------------------------------------------------------------------------
  it("unconditionally disables canSign and canSubmit on Preprod and Mainnet even with adversarial flags", () => {
    for (const environment of ["preprod", "mainnet"] as const) {
      const review = prepareVaultTransaction({
        uiAction: "CreateVault",
        environment,
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        verifiedDeployment: VERIFIED_DEPLOYMENT,
        blueprintVerified: true,
        isIsolatedYaciTestWallet: true, // adversarial attempt to unlock signing
        nowMs: Date.now(),
        fundingUtxo: FUNDING_UTXO,
      });

      expect(review.canSign).toBe(false);
      expect(review.canSubmit).toBe(false);
      if (environment === "mainnet") {
        expect(review.status).toBe("BLOCKED");
        expect(review.unsignedCborHex).toBeNull();
      }
    }
  });

  it("maps all 11 UI actions to their exact off-chain MeshJS builder contracts", () => {
    const actions: MandateUiAction[] = [
      "CreateVault",
      "Deposit",
      "RegisterAgent",
      "RotateAgent",
      "UpdatePolicy",
      "RevokeAgent",
      "EmergencyWithdraw",
      "CloseVault",
      "SubmitRebalance",
      "SettleRebalance",
      "CancelRebalance",
    ];
    for (const act of actions) {
      const contract = getMeshBuilderContract(act);
      expect(contract.module).toMatch(/^off-chain\/src\/vault\/(builders|admin|lifecycle)\.ts$/);
      expect(contract.method.length).toBeGreaterThan(0);
    }
  });
});

describe("M06-B artifact review", () => {
  const request = {
    uiAction: "CreateVault",
    environment: "yaci-devnet",
    walletConnected: true,
    networkStatus: "PREPROD_VERIFIED",
    verifiedDeployment: VERIFIED_DEPLOYMENT,
    blueprintVerified: true,
    isIsolatedYaciTestWallet: true,
    nowMs: Date.now(),
    fundingUtxo: FUNDING_UTXO,
  } as const;

  it("shows a proposed Vault reference without fabricating CBOR or a fee", () => {
    const reference = { transaction_id: "56".repeat(32), output_index: 2 };
    const review = prepareVaultTransaction({
      ...request, verifiedDeployment: { ...VERIFIED_DEPLOYMENT, vaultReferenceScriptRef: reference },
    });
    expect(review.status).toBe("REVIEW_ONLY");
    expect(review.referenceInputs).toEqual([reference]);
    expect(review.unsignedCborHex).toBeNull();
    expect(review.estimatedFeeLovelace).toBeNull();
    expect(review.canSign).toBe(false);
  });

  it("keeps an ABI v3 preview without injecting an optional reference", () => {
    const review = prepareVaultTransaction(request);
    expect(review.status).toBe("REVIEW_ONLY");
    expect(review.referenceInputs).toEqual([]);
    expect(review.scriptHash).toBe(VERIFIED_DEPLOYMENT.vaultScriptHash);
    expect(review.canSubmit).toBe(false);
  });

  it("never exposes CBOR, fees, or signing on the Preprod endpoint", async () => {
    const response = await prepareRoutePost(new Request("http://localhost/api/transactions/prepare", {
      method: "POST",
      body: JSON.stringify({ ...request, environment: "preprod", parameters: { lovelace: "10000000" } }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      unsignedCborHex: null, estimatedFeeLovelace: null, canSign: false, canSubmit: false,
    });
  });

  it("computes the exact CIP-57 hash and rejects a mismatch with the builder bundle", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mandate-sha-"));
    const file = path.join(directory, "plutus.json");
    const raw = JSON.stringify({ preamble: { plutusVersion: "v3" }, validators: [
      { title: "vault.vault.mint", hash: "aa".repeat(28), compiledCode: "590100" },
      { title: "test_escrow.test_escrow.mint", hash: "bb".repeat(28), compiledCode: "590200" },
    ] }, null, 2) + "\n";
    try {
      fs.writeFileSync(file, raw);
      expect(loadCompiledBlueprint(file)).toMatchObject({
        available: true, blueprintSha256: createHash("sha256").update(raw).digest("hex"),
      });
      vi.stubEnv("MANDATE_BLUEPRINT_PATH", file);
      vi.stubEnv("MANDATE_ENABLE_YACI_PREPARE", "1");
      const response = await prepareRoutePost(new Request("http://localhost/api/transactions/prepare", {
        method: "POST",
        body: JSON.stringify({ ...request, parameters: {} }),
      }));
      expect(await response.json()).toMatchObject({
        status: "UNAVAILABLE", reason: "Compiled blueprint differs from the builder bundle.",
        unsignedCborHex: null, canSign: false,
      });
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
