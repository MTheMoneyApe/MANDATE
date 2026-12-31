"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  classifyCip30Error,
  detectCip30Wallets,
  INITIAL_WALLET_SNAPSHOT,
  readCip30WalletSnapshot,
  readFromEnabledCip30Api,
  signAndSubmitPreprodTx as signAndSubmitPreprodTxWithApi,
  type Cip30WalletApi,
  type DetectedCip30Wallet,
  type LiveWalletSnapshot,
  type PreprodSubmitResult,
  type PreprodVerifierFn,
} from "@/lib/wallet/cip30";

export interface WalletContextValue {
  detectedWallets: DetectedCip30Wallet[];
  snapshot: LiveWalletSnapshot;
  isConnecting: boolean;
  isRefreshing: boolean;
  accountChangedNotice: string | null;
  connectWallet: (walletId: string) => Promise<void>;
  refreshWallet: () => Promise<void>;
  disconnectWallet: () => void;
  refreshDetectedWallets: () => void;
  signAndSubmitPreprodTx: (unsignedCborHex: string) => Promise<PreprodSubmitResult>;
}

const WalletContext = createContext<WalletContextValue | undefined>(undefined);

/**
 * Explicit CIP-30 Wallet Provider.
 *
 * Security invariants:
 * - Never auto-reconnects on mount.
 * - `signAndSubmitPreprodTx` enforces 3-layer Mainnet defense-in-depth,
 *   requires `PREPROD_VERIFIED`, and requires `MANDATE_ENABLE_PREPROD_PREPARE=1`.
 * - Uses monotonic `requestSeqRef` to discard stale async responses after
 *   disconnect or wallet switch.
 * - Detects account/network changes on explicit refresh.
 */
export function WalletProvider({
  children,
  verifyPreprod,
}: {
  children: React.ReactNode;
  verifyPreprod?: PreprodVerifierFn;
}) {
  const [detectedWallets, setDetectedWallets] = useState<DetectedCip30Wallet[]>(
    []
  );
  const [snapshot, setSnapshot] = useState<LiveWalletSnapshot>(
    INITIAL_WALLET_SNAPSHOT
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [accountChangedNotice, setAccountChangedNotice] = useState<
    string | null
  >(null);

  const activeApiRef = useRef<Cip30WalletApi | null>(null);
  const requestSeqRef = useRef(0);

  const refreshDetectedWallets = useCallback(() => {
    setDetectedWallets(detectCip30Wallets());
  }, []);

  // Detect injected wallets passively (does NOT connect or call .enable())
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDetectedWallets(detectCip30Wallets());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const disconnectWallet = useCallback(() => {
    requestSeqRef.current += 1;
    activeApiRef.current = null;
    setIsConnecting(false);
    setIsRefreshing(false);
    setAccountChangedNotice(null);
    setSnapshot(INITIAL_WALLET_SNAPSHOT);
  }, []);

  const connectWallet = useCallback(
    async (walletId: string) => {
      const seq = ++requestSeqRef.current;
      setIsConnecting(true);
      setAccountChangedNotice(null);
      setSnapshot((prev) => ({ ...prev, error: null }));

      try {
        const result = await readCip30WalletSnapshot({
          walletId,
          verifyPreprod,
        });

        // Discard stale async response if user disconnected or started a newer request
        if (seq !== requestSeqRef.current) return;

        activeApiRef.current = result.api;
        setSnapshot(result.snapshot);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        activeApiRef.current = null;
        setSnapshot({
          ...INITIAL_WALLET_SNAPSHOT,
          error: classifyCip30Error(err),
        });
      } finally {
        if (seq === requestSeqRef.current) {
          setIsConnecting(false);
        }
      }
    },
    [verifyPreprod]
  );

  const refreshWallet = useCallback(async () => {
    const api = activeApiRef.current;
    if (!api || !snapshot.walletId || !snapshot.walletName) return;

    const seq = ++requestSeqRef.current;
    const prevAddress = snapshot.changeAddressHex;
    const prevNetwork = snapshot.networkId;
    setIsRefreshing(true);

    try {
      const result = await readFromEnabledCip30Api({
        walletId: snapshot.walletId,
        walletName: snapshot.walletName,
        api,
        verifyPreprod,
      });

      if (seq !== requestSeqRef.current) return;

      if (
        prevAddress &&
        result.snapshot.changeAddressHex &&
        prevAddress !== result.snapshot.changeAddressHex
      ) {
        setAccountChangedNotice(
          "Wallet account changed since last sync. Balances and address updated."
        );
      } else if (
        prevNetwork !== null &&
        result.snapshot.networkId !== prevNetwork
      ) {
        setAccountChangedNotice(
          "Wallet network changed since last sync. Re-evaluating Preprod verification."
        );
      }

      setSnapshot(result.snapshot);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setSnapshot((prev) => ({
        ...prev,
        error: classifyCip30Error(err),
      }));
    } finally {
      if (seq === requestSeqRef.current) {
        setIsRefreshing(false);
      }
    }
  }, [
    snapshot.changeAddressHex,
    snapshot.networkId,
    snapshot.walletId,
    snapshot.walletName,
    verifyPreprod,
  ]);

  const signAndSubmitPreprodTx = useCallback(
    async (unsignedCborHex: string): Promise<PreprodSubmitResult> => {
      const api = activeApiRef.current;
      if (!api) {
        throw new Error(
          "No active CIP-30 wallet session. Connect a verified Preprod wallet first."
        );
      }
      return signAndSubmitPreprodTxWithApi({
        api,
        snapshot,
        unsignedCborHex,
      });
    },
    [snapshot]
  );

  return (
    <WalletContext.Provider
      value={{
        detectedWallets,
        snapshot,
        isConnecting,
        isRefreshing,
        accountChangedNotice,
        connectWallet,
        refreshWallet,
        disconnectWallet,
        refreshDetectedWallets,
        signAndSubmitPreprodTx,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used within WalletProvider");
  }
  return ctx;
}
