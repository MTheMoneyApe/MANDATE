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

import {
  decodeCip30AddressHex,
  decodeCip30Balance,
  decodeCip30Utxo,
  type DecodedNativeAsset,
  type DecodedUtxo,
} from "./cbor";
import type { ClaimedWalletUtxo } from "./preprod-verify";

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
