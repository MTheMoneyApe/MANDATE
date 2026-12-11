import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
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

  // -------------------------------------------------------------------------
  // 5. M06-B Reference Scripts, Verified Artifacts & Non-Hardcoded Preprod Fees
  // -------------------------------------------------------------------------
  it("surfaces Vault Reference Script UTxO in Reference Inputs and verifiedArtifacts (M06-B)", () => {
    const refScriptUtxo = { transaction_id: "77".repeat(32), output_index: 1 };
    const blueprintSha = "a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef";

    const review = prepareVaultTransaction({
      uiAction: "CreateVault",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: {
        ...VERIFIED_DEPLOYMENT,
        vaultReferenceScriptRef: refScriptUtxo,
      },
      blueprintVerified: true,
      blueprintSha256: blueprintSha,
      isIsolatedYaciTestWallet: true,
      nowMs: Date.now(),
      fundingUtxo: FUNDING_UTXO,
    });

    expect(review.status).toBe("PREPARED_CBOR");
    expect(review.referenceInputs).toEqual([refScriptUtxo]);
    expect(review.referenceInputDetails).toEqual([
      {
        txHash: refScriptUtxo.transaction_id,
        outputIndex: refScriptUtxo.output_index,
        role: "VAULT_REFERENCE_SCRIPT",
        label: "Vault Reference Script UTxO (M06-B · ABI v3)",
      },
    ]);
    expect(review.verifiedArtifacts).toEqual({
      abiVersion: 3,
      vaultBytecodePreserved: true,
      blueprintSha256: blueprintSha,
      scriptHash: VERIFIED_DEPLOYMENT.vaultScriptHash,
      referenceScriptStatus: "REFERENCE_SCRIPT_UTXO",
      referenceScriptRef: refScriptUtxo,
    });
    expect(review.meshBuilderContract.supportsReferenceScript).toBe(true);
    expect(review.meshBuilderContract.referenceScriptHelper).toBe(
      "vaultScriptSource(deployment, reference)"
    );
    expect(review.feeSummary.status).toBe("YACI_INDICATIVE_ESTIMATE");
    expect(review.estimatedFeeLovelace).toBe("450000");
  });

  it("reports ATTACHED_BYTECODE when vaultReferenceScriptRef is omitted and preserves ABI v3", () => {
    const review = prepareVaultTransaction({
      uiAction: "CreateVault",
      environment: "yaci-devnet",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_DEPLOYMENT,
      blueprintVerified: true,
      isIsolatedYaciTestWallet: true,
      nowMs: Date.now(),
      fundingUtxo: FUNDING_UTXO,
    });

    expect(review.verifiedArtifacts.abiVersion).toBe(3);
    expect(review.verifiedArtifacts.vaultBytecodePreserved).toBe(true);
    expect(review.verifiedArtifacts.referenceScriptStatus).toBe("ATTACHED_BYTECODE");
    expect(review.referenceInputs).toEqual([]);
    expect(review.referenceInputDetails).toEqual([]);
  });

  it("NEVER hardcodes Yaci-observed fees on Preprod (returns FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL & M06-C lock)", () => {
    const review = prepareVaultTransaction({
      uiAction: "CreateVault",
      environment: "preprod",
      walletConnected: true,
      networkStatus: "PREPROD_VERIFIED",
      verifiedDeployment: VERIFIED_DEPLOYMENT,
      blueprintVerified: true,
      isIsolatedYaciTestWallet: true, // adversarial attempt
      nowMs: Date.now(),
      fundingUtxo: FUNDING_UTXO,
    });

    expect(review.estimatedFeeLovelace).toBeNull();
    expect(review.feeSummary.status).toBe("FEE_UNAVAILABLE_WITHOUT_PREPROD_EVAL");
    expect(review.feeSummary.lovelace).toBeNull();
    expect(review.feeSummary.source).toBe("preprod-eval-required");
    expect(review.canSign).toBe(false);
    expect(review.canSubmit).toBe(false);
    expect(review.reason).toContain("M06-C");
  });

  it("computes deterministic SHA-256 hash when loading a valid CIP-57 blueprint", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mandate-bp-sha-"));
    try {
      const validPath = path.join(tmpDir, "plutus.json");
      fs.writeFileSync(
        validPath,
        JSON.stringify({
          preamble: { plutusVersion: "v3" },
          validators: [
            { title: "vault.vault.mint", hash: "aa".repeat(28), compiledCode: "590100" },
            { title: "test_escrow.test_escrow.mint", hash: "bb".repeat(28), compiledCode: "590200" },
          ],
        })
      );
      const loaded = loadCompiledBlueprint(validPath);
      expect(loaded.available).toBe(true);
      expect(loaded.blueprintSha256).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
