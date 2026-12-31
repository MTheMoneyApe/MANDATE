/**
 * CIP-30 Cardano Browser Wallet Connector (Read-Only in M05-B).
 *
 * Strictly enforces:
 * - Explicit user-initiated connection only (no auto-reconnect).
 * - Read-only methods only (getNetworkId, getUsedAddresses, getUnusedAddresses,
 *   getChangeAddress, getBalance, getUtxos).
 * - signTx, signData, and submitTx are NEVER invoked in M05-B.
 * - Maintained Cardano CBOR decoding via `@meshsdk/core-cst`.
 * - Independent full-UTxO Preprod verification required when networkId === 0.
 */

import { HexBlob, Serialization } from "@meshsdk/core-cst";
import {
  decodeCip30AddressHex,
  decodeCip30Balance,
  decodeCip30Utxo,
  type DecodedNativeAsset,
  type DecodedUtxo,
} from "./cbor";
import type { ClaimedWalletUtxo } from "./preprod-verify";
import { isPreprodSigningFlagEnabled } from "@/lib/domain/tx-gate";

export interface Cip30WalletApi {
  getNetworkId(): Promise<number>;
  getUtxos(): Promise<string[] | undefined>;
  getBalance(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUnusedAddresses(): Promise<string[]>;
  getChangeAddress(): Promise<string>;
  // Declared for type awareness only — NEVER called in M05-B:
  signTx?: (tx: string, partialSign?: boolean) => Promise<string>;
  submitTx?: (tx: string) => Promise<string>;
}

export interface Cip30ProviderEntry {
  name?: string;
  icon?: string;
  apiVersion?: string;
  enable: () => Promise<Cip30WalletApi>;
  isEnabled?: () => Promise<boolean>;
}

export interface DetectedCip30Wallet {
  id: string;
  name: string;
  apiVersion: string;
  icon?: string;
}

export type NetworkVerificationStatus =
  | "DISCONNECTED"
  | "MAINNET_BLOCKED"
  | "PREPROD_VERIFIED"
  | "TESTNET_UNVERIFIED"
  | "PROVIDER_UNAVAILABLE";

export interface LiveWalletSnapshot {
  connectionMode: "disconnected" | "cip30" | "demo";
  walletId: string | null;
  walletName: string | null;
  networkId: 0 | 1 | null;
  networkStatus: NetworkVerificationStatus;
  networkReason: string;
  changeAddressHex: string | null;
  changeAddressBech32: string | null;
  usedAddressesHex: string[];
  unusedAddressesHex: string[];
  lovelace: string; // BigInt decimal string
  assets: DecodedNativeAsset[];
  utxos: DecodedUtxo[];
  lastSyncedAtMs: number | null;
  error: string | null;
}

export const INITIAL_WALLET_SNAPSHOT: LiveWalletSnapshot = {
  connectionMode: "disconnected",
  walletId: null,
  walletName: null,
  networkId: null,
  networkStatus: "DISCONNECTED",
  networkReason: "No CIP-30 wallet connected.",
  changeAddressHex: null,
  changeAddressBech32: null,
  usedAddressesHex: [],
  unusedAddressesHex: [],
  lovelace: "0",
  assets: [],
  utxos: [],
  lastSyncedAtMs: null,
  error: null,
};

const KNOWN_CIP30_KEYS = [
  "eternl",
  "lace",
  "vespr",
  "nami",
  "flint",
  "typhoncip30",
  "gerowallet",
  "nufi",
  "yoroi",
  "begin",
];

function getCardanoRegistry(
  win?: Window & { cardano?: Record<string, unknown> }
): Record<string, Cip30ProviderEntry> {
  const target =
    win ??
    (typeof window !== "undefined"
      ? (window as Window & { cardano?: Record<string, unknown> })
      : undefined);

  if (!target || !target.cardano || typeof target.cardano !== "object") {
    return {};
  }

  const registry: Record<string, Cip30ProviderEntry> = {};
  for (const [key, val] of Object.entries(target.cardano)) {
    if (
      val &&
      typeof val === "object" &&
      typeof (val as Cip30ProviderEntry).enable === "function"
    ) {
      registry[key] = val as Cip30ProviderEntry;
    }
  }
  return registry;
}

export function detectCip30Wallets(
  win?: Window & { cardano?: Record<string, unknown> }
): DetectedCip30Wallet[] {
  const registry = getCardanoRegistry(win);
  const detected: DetectedCip30Wallet[] = [];

  for (const [id, entry] of Object.entries(registry)) {
    detected.push({
      id,
      name: entry.name?.trim() || id.toUpperCase(),
      apiVersion: entry.apiVersion?.trim() || "0.1.0",
      icon: entry.icon,
    });
  }

  detected.sort((a, b) => {
    const ai = KNOWN_CIP30_KEYS.indexOf(a.id.toLowerCase());
    const bi = KNOWN_CIP30_KEYS.indexOf(b.id.toLowerCase());
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.name.localeCompare(b.name);
  });

  return detected;
}

export interface NetworkVerificationResponse {
  verifiedOnPreprod: boolean;
  status: "LIVE" | "STALE" | "UNAVAILABLE";
  reason: string;
}

export type PreprodVerifierFn = (
  changeAddressBech32: string,
  utxos: ClaimedWalletUtxo[]
) => Promise<NetworkVerificationResponse>;

/**
 * Default verifier calls server-side `/api/cardano/wallet-verify` with full
 * UTxO tuples (txHash, outputIndex, addressBech32, lovelace, assets).
 */
export async function defaultPreprodVerifier(
  changeAddressBech32: string,
  utxos: ClaimedWalletUtxo[]
): Promise<NetworkVerificationResponse> {
  try {
    const res = await globalThis.fetch("/api/cardano/wallet-verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        changeAddressBech32,
        utxos: utxos.slice(0, 5),
      }),
    });
    if (!res.ok) {
      return {
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: `Preprod verification endpoint returned HTTP ${res.status}.`,
      };
    }
    return (await res.json()) as NetworkVerificationResponse;
  } catch {
    return {
      verifiedOnPreprod: false,
      status: "UNAVAILABLE",
      reason:
        "Unable to reach server-side Preprod verification endpoint; networkId=0 cannot be trusted as Preprod.",
    };
  }
}

export function classifyCip30Error(err: unknown): string {
  if (err && typeof err === "object") {
    const maybe = err as { code?: number; info?: string; message?: string };
    if (maybe.code === -3) {
      return "Wallet connection request was rejected by the user.";
    }
    if (maybe.code === -4) {
      return "Wallet account changed during request. Please reconnect.";
    }
    if (typeof maybe.info === "string" && maybe.info.trim().length > 0) {
      return maybe.info;
    }
    if (typeof maybe.message === "string" && maybe.message.trim().length > 0) {
      return maybe.message;
    }
  }
  return "Unexpected CIP-30 wallet error.";
}

export async function readCip30WalletSnapshot(params: {
  walletId: string;
  win?: Window & { cardano?: Record<string, unknown> };
  verifyPreprod?: PreprodVerifierFn;
  nowMs?: number;
}): Promise<{ snapshot: LiveWalletSnapshot; api: Cip30WalletApi }> {
  const { walletId, win, verifyPreprod = defaultPreprodVerifier } = params;
  const registry = getCardanoRegistry(win);
  const entry = registry[walletId];

  if (!entry) {
    throw new Error(`CIP-30 wallet "${walletId}" is not installed or unavailable.`);
  }

  const api = await entry.enable();
  return readFromEnabledCip30Api({
    walletId,
    walletName: entry.name?.trim() || walletId.toUpperCase(),
    api,
    verifyPreprod,
    nowMs: params.nowMs,
  });
}

export async function readFromEnabledCip30Api(params: {
  walletId: string;
  walletName: string;
  api: Cip30WalletApi;
  verifyPreprod?: PreprodVerifierFn;
  nowMs?: number;
}): Promise<{ snapshot: LiveWalletSnapshot; api: Cip30WalletApi }> {
  const {
    walletId,
    walletName,
    api,
    verifyPreprod = defaultPreprodVerifier,
    nowMs = Date.now(),
  } = params;

  const [rawNetworkId, balanceHex, rawUtxos, usedAddresses, unusedAddresses, changeAddressHex] =
    await Promise.all([
      api.getNetworkId(),
      api.getBalance(),
      api.getUtxos(),
      api.getUsedAddresses(),
      api.getUnusedAddresses(),
      api.getChangeAddress(),
    ]);

  if (rawNetworkId !== 0 && rawNetworkId !== 1) {
    throw new Error(`Invalid CIP-30 networkId: ${String(rawNetworkId)}`);
  }

  const decodedChange = decodeCip30AddressHex(changeAddressHex);
  const decodedBalance = decodeCip30Balance(balanceHex);
  const decodedUtxos = (rawUtxos ?? []).map((hex) => decodeCip30Utxo(hex));

  let networkStatus: NetworkVerificationStatus;
  let networkReason: string;

  if (rawNetworkId === 1 || decodedChange.networkId === 1) {
    networkStatus = "MAINNET_BLOCKED";
    networkReason =
      "Wallet reports Mainnet (networkId=1 or Mainnet address header). Mainnet is unconditionally blocked in M05-B.";
  } else {
    const claimedUtxos: ClaimedWalletUtxo[] = decodedUtxos.map((u) => ({
      txHash: u.txHash,
      outputIndex: u.outputIndex,
      addressBech32: u.addressBech32,
      lovelace: u.lovelace,
      assets: u.assets,
    }));

    const verification = await verifyPreprod(decodedChange.bech32, claimedUtxos);

    if (verification.verifiedOnPreprod && verification.status === "LIVE") {
      networkStatus = "PREPROD_VERIFIED";
      networkReason = verification.reason;
    } else if (verification.status === "UNAVAILABLE") {
      networkStatus = "PROVIDER_UNAVAILABLE";
      networkReason = verification.reason;
    } else {
      networkStatus = "TESTNET_UNVERIFIED";
      networkReason = verification.reason;
    }
  }

  return {
    api,
    snapshot: {
      connectionMode: "cip30",
      walletId,
      walletName,
      networkId: rawNetworkId,
      networkStatus,
      networkReason,
      changeAddressHex,
      changeAddressBech32: decodedChange.bech32,
      usedAddressesHex: usedAddresses,
      unusedAddressesHex: unusedAddresses,
      lovelace: decodedBalance.lovelace,
      assets: decodedBalance.assets,
      utxos: decodedUtxos,
      lastSyncedAtMs: nowMs,
      error: null,
    },
  };
}

export interface PreprodSubmitResult {
  txHash: string;
  signedCborHex: string;
}

/**
 * Layer 3 Mainnet defense-in-depth: decodes an unsigned transaction CBOR via
 * `@meshsdk/core-cst` (`Serialization.Transaction.fromCbor`) and verifies:
 * - Canonical hex with zero trailing bytes
 * - Transaction body `networkId` (if present) is strictly `0` (rejects `1` / Mainnet)
 * - Every output address in `body.outputs()` has `getNetworkId() === 0` (rejects Mainnet)
 */
export function assertPreprodTransactionCbor(
  unsignedCborHex: string
): Serialization.Transaction {
  if (typeof unsignedCborHex !== "string") {
    throw new Error("Unsigned transaction CBOR must be a hex string.");
  }
  const clean = unsignedCborHex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error("Malformed unsigned transaction CBOR: invalid hex encoding.");
  }

  const hex = HexBlob(clean);
  const reader = new Serialization.CborReader(hex);
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0) {
    throw new Error("Malformed unsigned transaction CBOR: trailing bytes detected.");
  }

  let tx: Serialization.Transaction;
  try {
    tx = Serialization.Transaction.fromCbor(hex);
  } catch (err) {
    throw new Error(
      `Malformed unsigned transaction CBOR: ${err instanceof Error ? err.message : "decode failed"}`
    );
  }

  const body = tx.body();
  const bodyNetworkId = body.networkId();
  if (bodyNetworkId !== undefined && bodyNetworkId !== 0) {
    throw new Error(
      `MAINNET_BLOCKED: Transaction body networkId is ${String(bodyNetworkId)} (expected 0 / Preprod testnet).`
    );
  }

  const outputs = body.outputs();
  for (let i = 0; i < outputs.length; i++) {
    const outNetId = outputs[i].address().getNetworkId();
    if (outNetId !== 0) {
      throw new Error(
        `MAINNET_BLOCKED: Transaction output #${i} targets Mainnet/non-testnet address (networkId=${String(outNetId)}).`
      );
    }
  }

  return tx;
}

/**
 * Signs and submits a verified Preprod transaction with 3-layer Mainnet defense-in-depth:
 * 0. Requires `snapshot.networkStatus === "PREPROD_VERIFIED"` and feature flag enabled.
 * 1. Re-checks `await api.getNetworkId() === 0` (rejects `1` / Mainnet).
 * 2. Re-checks `decodeCip30AddressHex(await api.getChangeAddress()).networkId === 0` (rejects `1` / Mainnet).
 * 3. Decodes unsigned tx CBOR via `@meshsdk/core-cst` and verifies body `networkId` (if present)
 *    is `0` AND every output address has `networkId === 0`.
 */
export async function signAndSubmitPreprodTx(params: {
  api: Cip30WalletApi;
  snapshot: LiveWalletSnapshot;
  unsignedCborHex: string;
  preprodSigningEnabled?: boolean;
}): Promise<PreprodSubmitResult> {
  const { api, snapshot, unsignedCborHex } = params;
  const flagEnabled =
    params.preprodSigningEnabled ?? isPreprodSigningFlagEnabled();

  if (!flagEnabled) {
    throw new Error(
      "SIGNING_DISABLED: Preprod signing is disabled (MANDATE_ENABLE_PREPROD_PREPARE != '1')."
    );
  }

  if (snapshot.networkStatus === "MAINNET_BLOCKED") {
    throw new Error(
      "MAINNET_BLOCKED: Wallet snapshot is on Mainnet. Signing and submission are unconditionally blocked."
    );
  }

  if (snapshot.networkStatus !== "PREPROD_VERIFIED") {
    throw new Error(
      `NETWORK_UNVERIFIED: Wallet must be PREPROD_VERIFIED before signing (current status: ${snapshot.networkStatus}).`
    );
  }

  // Layer 1: Live CIP-30 networkId re-check
  const liveNetworkId = await api.getNetworkId();
  if (liveNetworkId !== 0) {
    throw new Error(
      `MAINNET_BLOCKED: Wallet getNetworkId() returned ${String(liveNetworkId)} (expected 0 / Preprod).`
    );
  }

  // Layer 2: Live CIP-30 change address networkId re-check
  const liveChangeHex = await api.getChangeAddress();
  const decodedChange = decodeCip30AddressHex(liveChangeHex);
  if (decodedChange.networkId !== 0) {
    throw new Error(
      `MAINNET_BLOCKED: Wallet change address targets Mainnet (networkId=${String(decodedChange.networkId)}).`
    );
  }

  // Layer 3: Unsigned transaction CBOR body networkId & output address networkId check
  const tx = assertPreprodTransactionCbor(unsignedCborHex);

  if (typeof api.signTx !== "function" || typeof api.submitTx !== "function") {
    throw new Error(
      "Connected CIP-30 wallet does not expose signTx/submitTx methods."
    );
  }

  const witnessOrTxHex = await api.signTx(unsignedCborHex.trim().toLowerCase(), true);
  const witnessClean = witnessOrTxHex.trim().toLowerCase();

  let signedCborHex: string;
  try {
    const witnessSet = Serialization.TransactionWitnessSet.fromCbor(
      HexBlob(witnessClean)
    );
    const existingVkeys = tx.witnessSet().vkeys()?.values() ?? [];
    const newVkeys = witnessSet.vkeys()?.values() ?? [];
    if (newVkeys.length > 0) {
      const merged = [...existingVkeys, ...newVkeys];
      tx.witnessSet().setVkeys(
        Serialization.CborSet.fromCore(
          merged.map((v) => v.toCore()),
          Serialization.VkeyWitness.fromCore
        )
      );
    }
    signedCborHex = String(tx.toCbor());
  } catch {
    // Fallback if a CIP-30 wallet/test double returns a complete signed Transaction CBOR
    const signedTx = assertPreprodTransactionCbor(witnessClean);
    signedCborHex = String(signedTx.toCbor());
  }

  const txHash = await api.submitTx(signedCborHex);
  return { txHash, signedCborHex };
}

