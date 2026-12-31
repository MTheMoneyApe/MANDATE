import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Address,
  CredentialType,
  EnterpriseAddress,
  Hash28ByteBase16,
  NetworkId,
  Serialization,
  toPlutusData,
} from "@meshsdk/core-cst";
import { evaluateTxCapabilities } from "@/lib/domain/tx-gate";
import {
  assertPreprodTransactionCbor,
  signAndSubmitPreprodTx,
  type Cip30WalletApi,
  type LiveWalletSnapshot,
} from "@/lib/wallet/cip30";
import { decodePreprodVaultUtxos } from "@/app/api/cardano/vaults/route";
import { decodeVaultDatumCbor } from "@/lib/domain/vault-datum-decoder";
import { POST as prepareRoutePost } from "@/app/api/transactions/prepare/route";
import { deriveLiveMarketReadiness } from "@/components/vault/market-readiness-panel";
import { DEMO_REFERENCE_NOW_MS, DEMO_VAULTS } from "@/lib/adapters/mock-data";

const PREPROD_ADDR = Address.fromBech32(
  "addr_test1vzpwq95z3xyum8vqndgdd9mdnmafh3djcxnc6jemlgdmswcve6tkw"
);
const MAINNET_ADDR = EnterpriseAddress.fromCredentials(NetworkId.Mainnet, {
  type: CredentialType.KeyHash,
  hash: Hash28ByteBase16("ab".repeat(28)),
}).toAddress();

function buildUnsignedTxCbor(opts: {
  outputAddr: Address;
  bodyNetworkId?: number;
}): string {
  const txIn = new Serialization.TransactionInput("11".repeat(32) as never, 0n);
  const txOut = new Serialization.TransactionOutput(
    opts.outputAddr,
    new Serialization.Value(5_000_000n)
  );
  const body = new Serialization.TransactionBody(
    Serialization.CborSet.fromCore(
      [txIn.toCore()],
      Serialization.TransactionInput.fromCore
    ),
    [txOut],
    200_000n
  );
  if (opts.bodyNetworkId !== undefined) {
    body.setNetworkId(opts.bodyNetworkId as never);
  }
  const ws = new Serialization.TransactionWitnessSet();
  return String(new Serialization.Transaction(body, ws).toCbor());
}

function buildValidPreprodSnapshot(
  overrides?: Partial<LiveWalletSnapshot>
): LiveWalletSnapshot {
  return {
    connectionMode: "cip30",
    walletId: "lace",
    walletName: "Lace",
    networkId: 0,
    networkStatus: "PREPROD_VERIFIED",
    networkReason: "Verified unspent Preprod UTxO",
    changeAddressHex: String(PREPROD_ADDR.toBytes()),
    changeAddressBech32: PREPROD_ADDR.toBech32(),
    usedAddressesHex: [String(PREPROD_ADDR.toBytes())],
    unusedAddressesHex: [],
    lovelace: "25000000",
    assets: [],
    utxos: [],
    lastSyncedAtMs: DEMO_REFERENCE_NOW_MS,
    error: null,
    ...overrides,
  };
}

function buildMockWalletApi(overrides?: Partial<Cip30WalletApi>): Cip30WalletApi {
  const emptyWitnessCbor = String(
    new Serialization.TransactionWitnessSet().toCbor()
  );
  return {
    getNetworkId: vi.fn().mockResolvedValue(0),
    getUtxos: vi.fn().mockResolvedValue([]),
    getBalance: vi.fn().mockResolvedValue(
      String(new Serialization.Value(25_000_000n).toCbor())
    ),
    getUsedAddresses: vi.fn().mockResolvedValue([String(PREPROD_ADDR.toBytes())]),
    getUnusedAddresses: vi.fn().mockResolvedValue([]),
    getChangeAddress: vi.fn().mockResolvedValue(String(PREPROD_ADDR.toBytes())),
    signTx: vi.fn().mockResolvedValue(emptyWitnessCbor),
    submitTx: vi.fn().mockResolvedValue("cd".repeat(32)),
    ...overrides,
  };
}

function encodeAbiV4VaultDatumCbor(version = 4n): string {
  const ownerHash = "a1".repeat(28);
  const updaterHash = "b2".repeat(28);
  const oraclePolicy = "c3".repeat(28);
  const oracleName = "4f5241434c45";
  const oracleScript = "d4".repeat(28);
  const adapterScript = "e5".repeat(28);
  const orderScript = "f6".repeat(28);
  const askPolicy = "12".repeat(28);
  const askName = "5553444d"; // "USDM"
  const agentKey = "34".repeat(28);

  const datumShape = {
    alternative: 0,
    fields: [
      version, // version: 4
      { alternative: 0, fields: [ownerHash] }, // owner: VerificationKey
      {
        alternative: 0,
        fields: [
          { alternative: 0, fields: [ownerHash] },
          { alternative: 1, fields: [] }, // no stake cred (EnterpriseAddress)
        ],
      }, // payout: Address
      {
        alternative: 0,
        fields: [
          {
            alternative: 0,
            fields: [
              oraclePolicy,
              oracleName,
              oracleScript,
              { alternative: 0, fields: [updaterHash] },
              { alternative: 0, fields: ["", ""] }, // offer: tADA
              { alternative: 0, fields: [askPolicy, askName] }, // ask: USDM
              6n,
              6n,
            ],
          },
          adapterScript,
          orderScript,
          120_000n,
          180_000n,
          1_800_000n,
          100n,
          6n,
          15_000_000_000n,
          45_000_000_000n,
          2_000_000n,
          2_000_000n,
          5_000_000n,
          2500n,
          60_000n,
        ],
      }, // policy: VaultPolicy (15 fields)
      3n, // policy_version
      {
        alternative: 0,
        fields: [{ alternative: 0, fields: [agentKey, BigInt(DEMO_REFERENCE_NOW_MS + 86_400_000)] }],
      }, // agent: Some(AgentKey)
      7n, // nonce
      20797n, // budget_day
      1n, // trades_used
      5_000_000n, // lovelace_used
      { alternative: 0, fields: [] }, // status: Idle
      { alternative: 1, fields: [] }, // last_execution_end_ms: None
    ],
  };

  return String(toPlutusData(datumShape as never).toCbor());
}

describe("Step 3 — Preprod Web Gate, 3-Layer Mainnet Guard & Live Vault Discovery", () => {
  const idleVault = DEMO_VAULTS[0];
  const nowMs = DEMO_REFERENCE_NOW_MS;

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // -------------------------------------------------------------------------
  // (a) Mainnet is ALWAYS blocked even if preprodSigningEnabled: true
  // -------------------------------------------------------------------------
  describe("(a) Unconditional Mainnet blocking (impossible to bypass)", () => {
    it("blocks Mainnet in evaluateTxCapabilities even when preprodSigningEnabled is true", () => {
      vi.stubEnv("MANDATE_ENABLE_PREPROD_PREPARE", "1");
      const res = evaluateTxCapabilities({
        action: "CreateVault",
        walletConnected: true,
        networkStatus: "MAINNET_BLOCKED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs,
        preprodSigningEnabled: true,
      });

      expect(res.canPrepare).toBe(false);
      expect(res.canSign).toBe(false);
      expect(res.canSubmit).toBe(false);
      expect(res.prepareBlockReasons.map((r) => r.code)).toContain("MAINNET_BLOCKED");
      expect(res.signBlockReason.code).toBe("MAINNET_BLOCKED");
      expect(res.submitBlockReason.code).toBe("MAINNET_BLOCKED");
    });

    it("rejects Mainnet in POST /api/transactions/prepare with HTTP 403 even when flag is on", async () => {
      vi.stubEnv("MANDATE_ENABLE_PREPROD_PREPARE", "1");
      const res = await prepareRoutePost(
        new Request("http://localhost:3000/api/transactions/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uiAction: "CreateVault",
            environment: "mainnet",
            walletConnected: true,
            networkStatus: "PREPROD_VERIFIED",
          }),
        })
      );

      expect(res.status).toBe(403);
      const data = (await res.json()) as {
        status: string;
        canSign: boolean;
        canSubmit: boolean;
        blockReasons: { code: string }[];
      };
      expect(data.status).toBe("BLOCKED");
      expect(data.canSign).toBe(false);
      expect(data.canSubmit).toBe(false);
      expect(data.blockReasons.some((r) => r.code === "MAINNET_BLOCKED")).toBe(true);
    });

    it("rejects Mainnet in signAndSubmitPreprodTx across all 3 defense-in-depth layers", async () => {
      const validPreprodTx = buildUnsignedTxCbor({
        outputAddr: PREPROD_ADDR,
        bodyNetworkId: 0,
      });

      // Layer 1: api.getNetworkId() returns 1 (Mainnet)
      const apiMainnetNetId = buildMockWalletApi({
        getNetworkId: vi.fn().mockResolvedValue(1),
      });
      await expect(
        signAndSubmitPreprodTx({
          api: apiMainnetNetId,
          snapshot: buildValidPreprodSnapshot(),
          unsignedCborHex: validPreprodTx,
          preprodSigningEnabled: true,
        })
      ).rejects.toThrow(/MAINNET_BLOCKED/i);
      expect(apiMainnetNetId.signTx).not.toHaveBeenCalled();
      expect(apiMainnetNetId.submitTx).not.toHaveBeenCalled();

      // Layer 2: api.getChangeAddress() returns Mainnet address
      const apiMainnetChange = buildMockWalletApi({
        getChangeAddress: vi.fn().mockResolvedValue(String(MAINNET_ADDR.toBytes())),
      });
      await expect(
        signAndSubmitPreprodTx({
          api: apiMainnetChange,
          snapshot: buildValidPreprodSnapshot(),
          unsignedCborHex: validPreprodTx,
          preprodSigningEnabled: true,
        })
      ).rejects.toThrow(/MAINNET_BLOCKED/i);
      expect(apiMainnetChange.signTx).not.toHaveBeenCalled();
      expect(apiMainnetChange.submitTx).not.toHaveBeenCalled();

      // Layer 3a: Unsigned tx CBOR has Mainnet output address
      const mainnetOutputTx = buildUnsignedTxCbor({
        outputAddr: MAINNET_ADDR,
        bodyNetworkId: 0,
      });
      const apiClean = buildMockWalletApi();
      await expect(
        signAndSubmitPreprodTx({
          api: apiClean,
          snapshot: buildValidPreprodSnapshot(),
          unsignedCborHex: mainnetOutputTx,
          preprodSigningEnabled: true,
        })
      ).rejects.toThrow(/MAINNET_BLOCKED/i);
      expect(apiClean.signTx).not.toHaveBeenCalled();
      expect(apiClean.submitTx).not.toHaveBeenCalled();

      // Layer 3b: Unsigned tx CBOR has body networkId === 1
      const mainnetBodyNetTx = buildUnsignedTxCbor({
        outputAddr: PREPROD_ADDR,
        bodyNetworkId: 1,
      });
      expect(() => assertPreprodTransactionCbor(mainnetBodyNetTx)).toThrow(
        /MAINNET_BLOCKED/i
      );
    });
  });

  // -------------------------------------------------------------------------
  // (b) Preprod signing/submission blocked when flag is off/unset
  // -------------------------------------------------------------------------
  describe("(b) Fail-closed default when MANDATE_ENABLE_PREPROD_PREPARE is off/unset", () => {
    it("blocks canSign and canSubmit in evaluateTxCapabilities when env flag is unset", () => {
      vi.stubEnv("MANDATE_ENABLE_PREPROD_PREPARE", "");
      vi.stubEnv("NEXT_PUBLIC_MANDATE_ENABLE_PREPROD_PREPARE", "");

      const res = evaluateTxCapabilities({
        action: "CreateVault",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs,
      });

      expect(res.canPrepare).toBe(true);
      expect(res.canSign).toBe(false);
      expect(res.canSubmit).toBe(false);
    });

    it("rejects signAndSubmitPreprodTx when feature flag is unset", async () => {
      vi.stubEnv("MANDATE_ENABLE_PREPROD_PREPARE", "");
      vi.stubEnv("NEXT_PUBLIC_MANDATE_ENABLE_PREPROD_PREPARE", "");

      const api = buildMockWalletApi();
      const validPreprodTx = buildUnsignedTxCbor({
        outputAddr: PREPROD_ADDR,
        bodyNetworkId: 0,
      });

      await expect(
        signAndSubmitPreprodTx({
          api,
          snapshot: buildValidPreprodSnapshot(),
          unsignedCborHex: validPreprodTx,
        })
      ).rejects.toThrow(/SIGNING_DISABLED/i);
      expect(api.signTx).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // (c) Preprod signing/submission permitted ONLY when PREPROD_VERIFIED + ABI v4 + flag on
  // -------------------------------------------------------------------------
  describe("(c) Preprod signing unlocked ONLY when PREPROD_VERIFIED + ABI v4 + flag=1", () => {
    it("sets canSign=true and canSubmit=true when PREPROD_VERIFIED, all ABI v4 checks pass, and flag is on", () => {
      const res = evaluateTxCapabilities({
        action: "Deposit",
        walletConnected: true,
        networkStatus: "PREPROD_VERIFIED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs,
        preprodSigningEnabled: true,
        vaultDatum: idleVault.datum,
        vaultIdentity: {
          threadNftPolicy: idleVault.threadNftPolicy,
          threadNftName: idleVault.threadNftName,
          vaultRef: idleVault.vaultRef,
        },
      });

      expect(res.canPrepare).toBe(true);
      expect(res.canSign).toBe(true);
      expect(res.canSubmit).toBe(true);
      expect(res.prepareBlockReasons).toHaveLength(0);
    });

    it("stays blocked on TESTNET_UNVERIFIED even when preprodSigningEnabled=true", () => {
      const res = evaluateTxCapabilities({
        action: "CreateVault",
        walletConnected: true,
        networkStatus: "TESTNET_UNVERIFIED",
        deploymentVerified: true,
        abiVersion: 4,
        nowMs,
        preprodSigningEnabled: true,
      });

      expect(res.canPrepare).toBe(false);
      expect(res.canSign).toBe(false);
      expect(res.canSubmit).toBe(false);
      expect(res.prepareBlockReasons.map((r) => r.code)).toContain(
        "NETWORK_UNVERIFIED"
      );
    });

    it("succeeds in signAndSubmitPreprodTx when all 3 Preprod layers and flag pass", async () => {
      const api = buildMockWalletApi();
      const validPreprodTx = buildUnsignedTxCbor({
        outputAddr: PREPROD_ADDR,
        bodyNetworkId: 0,
      });

      const result = await signAndSubmitPreprodTx({
        api,
        snapshot: buildValidPreprodSnapshot(),
        unsignedCborHex: validPreprodTx,
        preprodSigningEnabled: true,
      });

      expect(result.txHash).toBe("cd".repeat(32));
      expect(api.getNetworkId).toHaveBeenCalledTimes(1);
      expect(api.getChangeAddress).toHaveBeenCalledTimes(1);
      expect(api.signTx).toHaveBeenCalledTimes(1);
      expect(api.submitTx).toHaveBeenCalledTimes(1);
    });

    it("derives REAL_PREPROD_DISCOVERY and reflects executionAuthorized in MarketReadinessSnapshot", () => {
      const liveNet = {
        status: "LIVE" as const,
        network: "preprod" as const,
        provider: "blockfrost-preprod",
        slot: 88_123_456,
        reason: "Independently verified Cardano Preprod",
      };
      const liveVaults = {
        status: "LIVE" as const,
        code: "OK" as const,
        deploymentVerified: true,
        vaults: [{ ...idleVault, isDemoData: false }],
        rejectedCount: 0,
        reason: "Decoded 1 valid ABI v4 Preprod vault",
        fetchedAtMs: nowMs,
      };

      const flagOff = deriveLiveMarketReadiness(liveNet, liveVaults, false);
      expect(flagOff.provenance).toBe("REAL_PREPROD_DISCOVERY");
      expect(flagOff.state).toBe("VERIFIED");
      expect(flagOff.executionAuthorized).toBe(false);

      const flagOn = deriveLiveMarketReadiness(liveNet, liveVaults, true);
      expect(flagOn.provenance).toBe("REAL_PREPROD_DISCOVERY");
      expect(flagOn.state).toBe("VERIFIED");
      expect(flagOn.executionAuthorized).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // (d) Live vaults/route.ts decoding of Preprod ABI v4 UTxOs
  // -------------------------------------------------------------------------
  describe("(d) Live Preprod ABI v4 Vault UTxO decoding & fail-closed rejection", () => {
    const threadPolicy = "9a".repeat(28);
    const threadName = "5641554c543031"; // "VAULT01"
    const askUnit = `${"12".repeat(28)}5553444d`;
    const manifest = {
      network: "preprod" as const,
      abiVersion: 4 as const,
      vaultScriptAddress: PREPROD_ADDR.toBech32(),
      threadNftPolicyId: threadPolicy,
      threadNftName: threadName,
    };

    it("decodes a valid Preprod ABI v4 inline CBOR vault UTxO into VaultRecord (isDemoData: false)", () => {
      const datumCbor = encodeAbiV4VaultDatumCbor(4n);
      const decodedDatum = decodeVaultDatumCbor(datumCbor);
      expect(decodedDatum.version).toBe(4);
      expect(decodedDatum.nonce).toBe(7);
      expect(decodedDatum.policy_version).toBe(3);
      expect(decodedDatum.status.tag).toBe("Idle");

      const { vaults, rejectedCount } = decodePreprodVaultUtxos(
        [
          {
            tx_hash: "aa".repeat(32),
            output_index: 1,
            address: manifest.vaultScriptAddress,
            amount: [
              { unit: "lovelace", quantity: "500000000" },
              { unit: askUnit, quantity: "125000000" },
              { unit: `${threadPolicy}${threadName}`, quantity: "1" },
            ],
            inline_datum: datumCbor,
          },
        ],
        manifest
      );

      expect(rejectedCount).toBe(0);
      expect(vaults).toHaveLength(1);
      const v = vaults[0];
      expect(v.isDemoData).toBe(false);
      expect(v.threadNftPolicy).toBe(threadPolicy);
      expect(v.threadNftName).toBe(threadName);
      expect(v.vaultRef).toEqual({
        transaction_id: "aa".repeat(32),
        output_index: 1,
      });
      expect(v.datum.version).toBe(4);
      expect(v.datum.nonce).toBe(7);
      expect(v.holdings[0].vaultFreeAtoms).toBe("500000000");
      expect(v.holdings[1].vaultFreeAtoms).toBe("125000000");
    });

    it("rejects UTxOs with missing Thread NFT, wrong ABI version (v3), or malformed CBOR", () => {
      const v4Cbor = encodeAbiV4VaultDatumCbor(4n);
      const v3Cbor = encodeAbiV4VaultDatumCbor(3n);

      const { vaults, rejectedCount } = decodePreprodVaultUtxos(
        [
          // 1. Missing Thread NFT
          {
            tx_hash: "bb".repeat(32),
            output_index: 0,
            address: manifest.vaultScriptAddress,
            amount: [{ unit: "lovelace", quantity: "10000000" }],
            inline_datum: v4Cbor,
          },
          // 2. Wrong ABI version (v3 instead of v4)
          {
            tx_hash: "cc".repeat(32),
            output_index: 0,
            address: manifest.vaultScriptAddress,
            amount: [
              { unit: "lovelace", quantity: "10000000" },
              { unit: `${threadPolicy}${threadName}`, quantity: "1" },
            ],
            inline_datum: v3Cbor,
          },
          // 3. Malformed CBOR
          {
            tx_hash: "dd".repeat(32),
            output_index: 0,
            address: manifest.vaultScriptAddress,
            amount: [
              { unit: "lovelace", quantity: "10000000" },
              { unit: `${threadPolicy}${threadName}`, quantity: "1" },
            ],
            inline_datum: "deadbeef",
          },
        ],
        manifest
      );

      expect(vaults).toHaveLength(0);
      expect(rejectedCount).toBe(3);
    });
  });
});
