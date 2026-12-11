"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useState,
} from "react";
import {
  liveMandateAdapter,
  type DataSourceStatus,
  type LiveNetworkSnapshot,
  type LiveVaultDiscoveryResult,
} from "@/lib/adapters/live-adapter";

export type ActiveDataMode = "DEMO" | "LIVE";

interface DataSourceContextValue {
  mode: ActiveDataMode;
  status: DataSourceStatus;
  liveNetwork: LiveNetworkSnapshot | null;
  liveVaults: LiveVaultDiscoveryResult | null;
  isLoadingLive: boolean;
  liveError: string | null;
  setMode: (mode: ActiveDataMode) => void;
  refreshLive: () => Promise<void>;
}

const DataSourceContext = createContext<DataSourceContextValue | undefined>(
  undefined
);

/**
 * Manages explicit separation between DEMO (MockMandateAdapter) and
 * LIVE (LiveMandateAdapter against Preprod).
 *
 * NEVER silently substitutes mock data when mode === "LIVE".
 */
export function DataSourceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mode, setModeState] = useState<ActiveDataMode>("DEMO");
  const [liveNetwork, setLiveNetwork] = useState<LiveNetworkSnapshot | null>(
    null
  );
  const [liveVaults, setLiveVaults] = useState<LiveVaultDiscoveryResult | null>(
    null
  );
  const [isLoadingLive, setIsLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const refreshLive = useCallback(async () => {
    setIsLoadingLive(true);
    setLiveError(null);
    try {
      const [net, vaults] = await Promise.all([
        liveMandateAdapter.getNetworkStatus(),
        liveMandateAdapter.discoverVaults(),
      ]);
      setLiveNetwork(net);
      setLiveVaults(vaults);
    } catch (err) {
      setLiveError(
        err instanceof Error
          ? err.message
          : "Unable to reach server-side Preprod provider."
      );
    } finally {
      setIsLoadingLive(false);
    }
  }, []);

  const setMode = useCallback(
    (next: ActiveDataMode) => {
      setModeState(next);
      if (next === "LIVE") {
        void refreshLive();
      } else {
        setLiveError(null);
      }
    },
    [refreshLive]
  );

  const status: DataSourceStatus =
    mode === "DEMO"
      ? "DEMO"
      : liveVaults?.status ?? liveNetwork?.status ?? "UNAVAILABLE";

  return (
    <DataSourceContext.Provider
      value={{
        mode,
        status,
        liveNetwork,
        liveVaults,
        isLoadingLive,
        liveError,
        setMode,
        refreshLive,
      }}
    >
      {children}
    </DataSourceContext.Provider>
  );
}

export function useDataSource() {
  const ctx = useContext(DataSourceContext);
  if (!ctx) {
    throw new Error("useDataSource must be used within DataSourceProvider");
  }
  return ctx;
}

export function useOptionalDataSource() {
  return useContext(DataSourceContext);
}
