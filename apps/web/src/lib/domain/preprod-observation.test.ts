// @vitest-environment node
import { expect, it } from "vitest";
import { observeIdle } from "./preprod-observation";

// Synthetic Plutus CBOR for projection tests only.
const policy = "aa".repeat(28);
const name = "bb".repeat(32);
const manifest = { network: "preprod", abiVersion: 3, vaultScriptAddress: "fixture", threadNftPolicyId: policy } as const;
const con = (...items: string[]) => "d8799f" + items.join("") + "ff";
const none = "d87a80";
const datum = con("03", con("581c" + policy), con(), con(...Array(15).fill("01")),
  "02", none, "04", "00", "00", "00", con(), none);
const row = { address: "fixture", tx_hash: "cc".repeat(32), output_index: 0,
  amount: [{ unit: policy + name, quantity: "1" }], inline_datum: datum };

it("projects only observed counters for the exact Idle thread", () => {
  expect(observeIdle(row, manifest, name)).toEqual({ nonce: 4, policyVersion: 2, ref: row.tx_hash + "#0" });
});
it("withholds partial, incompatible or unrelated records", () => {
  expect(observeIdle(row, manifest, "dd".repeat(32))).toBeNull();
  for (const inline_datum of ["ff", datum.replace("9f03", "9f02"), datum.slice(0,-6)]) {
    expect(observeIdle({ ...row, inline_datum }, manifest, name)).toBeNull();
  }
});
