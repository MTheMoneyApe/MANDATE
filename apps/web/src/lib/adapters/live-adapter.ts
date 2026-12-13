import type { VaultRecord } from "@/lib/types/ui";

export type DataSourceStatus = "DEMO" | "LIVE" | "STALE" | "UNAVAILABLE";

export interface LiveNetworkSnapshot {
  status: Exclude<DataSourceStatus, "DEMO">;
  network: "preprod" | "unknown";
  provider: string;
  slot?: number;
  tipTimeMs?: number;
  reason: string;
}

export interface LiveVaultDiscoveryResult {
  status: Exclude<DataSourceStatus, "DEMO">;
  code?: "VAULT_DEPLOYMENT_UNAVAILABLE" | "PROVIDER_UNAVAILABLE" | "ABI_INCOMPATIBLE" | "OK";
  deploymentVerified: boolean;
  observation?: { nonce: number; policyVersion: number; ref: string } | null;
  vaults: VaultRecord[];
  rejectedCount: number;
  reason: string;
  fetchedAtMs: number;
}

/**
 * LiveMandateAdapter reads exclusively from server-side Route Handlers (`/api/cardano/*`)
 * so provider API keys never enter the browser bundle.
 *
 * INVARIANT: Never silently falls back to MockMandateAdapter.
 * When Preprod contracts are not deployed or provider is offline, explicitly returns
 * `status: "UNAVAILABLE"` with `code: "VAULT_DEPLOYMENT_UNAVAILABLE"` or `"PROVIDER_UNAVAILABLE"`.
 */
export class LiveMandateAdapter {
  readonly mode = "live" as const;

  constructor(private readonly fetchImpl?: typeof fetch) {}

  private runFetch(input: RequestInfo | URL, init?: RequestInit) {
    const fn = this.fetchImpl ?? globalThis.fetch;
    return fn(input, init);
  }

  async getNetworkStatus(): Promise<LiveNetworkSnapshot> {
    try {
      const res = await this.runFetch("/api/cardano/network", {
        cache: "no-store",
      });
      if (!res.ok) {
        return {
          status: "UNAVAILABLE",
          network: "unknown",
          provider: "server-api",
          reason: `Cardano network endpoint returned HTTP ${res.status}.`,
        };
      }
      return (await res.json()) as LiveNetworkSnapshot;
    } catch {
      return {
        status: "UNAVAILABLE",
        network: "unknown",
        provider: "server-api",
        reason: "Unable to contact /api/cardano/network.",
      };
    }
  }

  async discoverVaults(): Promise<LiveVaultDiscoveryResult> {
    const now = Date.now();
    try {
      const res = await this.runFetch("/api/cardano/vaults", {
        cache: "no-store",
      });
      if (!res.ok) {
        return {
          status: "UNAVAILABLE",
          code: "PROVIDER_UNAVAILABLE",
          deploymentVerified: false,
          vaults: [],
          rejectedCount: 0,
          reason: `Vault discovery endpoint returned HTTP ${res.status}.`,
          fetchedAtMs: now,
        };
      }
      return (await res.json()) as LiveVaultDiscoveryResult;
    } catch {
      return {
        status: "UNAVAILABLE",
        code: "PROVIDER_UNAVAILABLE",
        deploymentVerified: false,
        vaults: [],
        rejectedCount: 0,
        reason: "Unable to contact /api/cardano/vaults.",
        fetchedAtMs: now,
      };
    }
  }
}

export const liveMandateAdapter = new LiveMandateAdapter();
