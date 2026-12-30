import { describe, expect, it } from "vitest";

import {
  bundledBlueprint,
  findValidator,
  hasBundledBlueprint,
} from "./contract.js";
import { vaultDeployment } from "./vault/builders.js";
import {
  minswapV2AdapterDeployment,
  vaultSettingsDeployment,
} from "./vault/minswap-adapter.js";
import { oracleDeployment } from "./vault/oracle.js";

// The blueprint is bundled before tests run (the npm "pretest" hook calls
// scripts/bundle-blueprint.mjs), so these run only once the on-chain component
// has been built. They need no wallet or network — script parameterisation and
// address derivation are pure.
const bundled = hasBundledBlueprint();

const SEED_UTXO = {
  txHash: "0000000000000000000000000000000000000000000000000000000000000000",
  outputIndex: 0,
};
const KEY_HASH = "00000000000000000000000000000000000000000000000000000000";

describe("MANDATE bundled blueprint", () => {
  it.runIf(bundled)("bundles all MANDATE validators and excludes removed giftcard template", () => {
    expect(bundledBlueprint).not.toBeNull();
    expect(findValidator(bundledBlueprint!, "vault.mint").length).toBeGreaterThan(0);
    expect(findValidator(bundledBlueprint!, "minswap_v2_adapter.spend").length).toBeGreaterThan(0);
    expect(findValidator(bundledBlueprint!, "oracle_feed.mint").length).toBeGreaterThan(0);
    expect(findValidator(bundledBlueprint!, "vault_settings.mint").length).toBeGreaterThan(0);
    expect(
      bundledBlueprint!.validators.some((v) => v.title.toLowerCase().includes("giftcard")),
    ).toBe(false);
  });

  it.runIf(bundled)(
    "derives parameterized vault, adapter, oracle, and vault_settings addresses from the bundled blueprint",
    () => {
      const settings = vaultSettingsDeployment(SEED_UTXO, KEY_HASH, 0);
      const vault = vaultDeployment(
        SEED_UTXO,
        { policyId: settings.policyId, tokenName: settings.name },
        0,
      );
      const adapter = minswapV2AdapterDeployment(vault.policyId, vault.name, 0);
      const oracle = oracleDeployment(SEED_UTXO, KEY_HASH, 0);

      for (const policyId of [settings.policyId, vault.policyId, adapter.scriptHash, oracle.policyId]) {
        expect(policyId).toMatch(/^[0-9a-f]{56}$/);
      }
      for (const addr of [settings.address, vault.address, adapter.address, oracle.address]) {
        expect(addr.startsWith("addr_test1")).toBe(true);
      }
    },
  );

  it.runIf(bundled)("binds the vault policy id to the VaultSettings instance", () => {
    const s0 = vaultSettingsDeployment({ ...SEED_UTXO, outputIndex: 0 }, KEY_HASH, 0);
    const s1 = vaultSettingsDeployment({ ...SEED_UTXO, outputIndex: 1 }, KEY_HASH, 0);
    const v0 = vaultDeployment(SEED_UTXO, { policyId: s0.policyId, tokenName: s0.name }, 0);
    const v1 = vaultDeployment(SEED_UTXO, { policyId: s1.policyId, tokenName: s1.name }, 0);
    expect(v0.policyId).not.toBe(v1.policyId);
    expect(v0.address).not.toBe(v1.address);
  });
});
