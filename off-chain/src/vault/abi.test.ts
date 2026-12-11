import { resolveDataHash } from "@meshsdk/core";
import { expect, it } from "vitest";

import { policyData } from "./builders.js";

it("matches the Aiken VaultPolicy v2 Plutus Data hash", () => {
  const oracleKey = "22".repeat(28);
  const policy = policyData({
    oracle: {
      policy: oracleKey, name: "6f7261636c65", script: oracleKey,
      updater: { kind: "key", hash: oracleKey },
      offer: { policy: "", name: "" }, ask: { policy: "44".repeat(28), name: "74657374" },
      offerDecimals: 6n, askDecimals: 6n,
    },
    adapterScript: oracleKey, orderMarkerPolicy: oracleKey,
    maxOracleAgeMs: 60_000n, maxValidityMs: 10_000n, maxOrderLifetimeMs: 60_000n,
    maxSlippageBps: 100n, maxTradesPerDay: 4n, maxTradeLovelace: 10_000_000n,
    maxDailyLovelace: 20_000_000n, maxBatcherFeeLovelace: 1_000_000n,
    maxOrderDepositLovelace: 2_000_000n, minVaultLovelace: 3_000_000n,
    maxTradeBps: 2500n, cooldownMs: 60_000n,
  });
  expect(resolveDataHash(policy)).toBe("cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4");
});
