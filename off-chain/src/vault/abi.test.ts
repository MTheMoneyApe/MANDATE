import { pubKeyAddress, resolveDataHash, serializeAddressObj } from "@meshsdk/core";
import { expect, it } from "vitest";

import { initialVaultData, policyData, type VaultPolicy } from "./builders.js";
import { bundledBlueprint } from "../blueprint.generated.js";
import { escrowDeployment, markerName } from "./lifecycle.js";

const oracleKey = "22".repeat(28);
const fixture: VaultPolicy = {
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
};

it("matches the Aiken VaultPolicy Plutus Data hash", () => {
  expect(resolveDataHash(policyData(fixture))).toBe("cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4");
});


it("matches the Aiken VaultDatum v3 Plutus Data hash", () => {
  const owner = "11".repeat(28);
  const payout = serializeAddressObj(pubKeyAddress(owner), 0);
  expect(resolveDataHash(initialVaultData(owner, payout, fixture, 0n)))
    .toBe("4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f");
});


it("matches the Aiken order marker domain, input and nonce vector", () => {
  expect(markerName({ txHash: "55".repeat(32), outputIndex: 1 }, 0n))
    .toBe("da07610b69afc316e3f3328c915a038173c75cde0f290a0937351f71ff1c8994");
});

const escrowTemplate = bundledBlueprint?.validators.find(({ title }) =>
  title === "test_escrow.test_escrow.mint",
);
it.runIf(Boolean(escrowTemplate))("derives the escrow policy from the CIP-57 script encoding", () => {
  expect(escrowDeployment(0).policyId).toBe(escrowTemplate?.hash);
});
