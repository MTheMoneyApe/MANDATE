import { pubKeyAddress, serializeAddressObj, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { simulatedFill, simulatedSwap } from "./simulated-dex.js";

describe("SIMULATED DEX", () => {
  it("rounds ask atoms down, retains the fee and preserves the constant-product floor", () => {
    const quote = simulatedSwap(20_000_000n, 24_750_000n, 4_000_000n, 4_114_682n, 30n);
    expect(quote).toEqual({ received: 4_114_682n, nextIn: 24_000_000n, nextOut: 20_635_318n });
    expect(quote.nextIn * quote.nextOut).toBeGreaterThan(20_000_000n * 24_750_000n);
    expect(simulatedSwap(3n, 10n, 3n, 5n, 0n).received).toBe(5n);
  });

  it("rejects a manipulated reserve ratio, insufficient fill and nonpositive or invalid parameters", () => {
    expect(() => simulatedSwap(20_000_000n, 20_000_000n, 4_000_000n, 3_960_000n, 30n)).toThrow("below order minimum");
    expect(() => simulatedSwap(20_000_000n, 24_750_000n, 4_000_000n, 4_114_683n, 30n)).toThrow("below order minimum");
    expect(() => simulatedSwap(100n, 100n, 1n, 1n, 30n)).toThrow("below order minimum");
    for (const fee of [-1n, 10_000n]) {
      expect(() => simulatedSwap(1n, 1n, 1n, 1n, fee)).toThrow("fee out of range");
    }
    expect(() => simulatedSwap(0n, 1n, 1n, 1n, 0n)).toThrow("positive atomic amounts");
  });

  it("pins the live reserve out-ref, custody address and exact pair", async () => {
    const maker = serializeAddressObj(pubKeyAddress("11".repeat(28)), 0);
    const token = "22".repeat(28) + "ab";
    const reserve: UTxO = {
      input: { txHash: "33".repeat(32), outputIndex: 1 },
      output: { address: maker, amount: [
        { unit: "lovelace", quantity: "20000000" }, { unit: token, quantity: "24750000" },
      ] },
    };
    const fill = (candidate: UTxO, ask = token) => simulatedFill(
      { fetchAddressUTxOs: async () => [candidate] }, maker, { ref: reserve.input, feeBps: 30n },
      "lovelace", ask, 4_000_000n, 3_960_000n,
    );
    await expect(fill(reserve)).resolves.toMatchObject({ reserves: reserve, received: 4_114_682n });
    await expect(fill({ ...reserve, input: { ...reserve.input, outputIndex: 2 } })).rejects.toThrow("unavailable");
    await expect(fill({ ...reserve, output: { ...reserve.output, address: "elsewhere" } })).rejects.toThrow("invalid");
    await expect(fill(reserve, "44".repeat(28))).rejects.toThrow("positive atomic amounts");
  });
});

it("preserves reserve accounting and the floor of the quote across deterministic inputs", () => {
  let seed = 0x4d414e44n;
  const sample = (bound: bigint) => {
    seed = (1_664_525n * seed + 1_013_904_223n) & 0xffff_ffffn;
    return seed % bound;
  };
  for (let i = 0; i < 512; i++) {
    const x = 1n + sample(100_000_000n);
    const y = 1n + sample(100_000_000n);
    const offered = 1n + sample(100_000_000n);
    const fee = sample(10_000n);
    const effective = offered * (10_000n - fee);
    const dividend = y * effective;
    const divisor = x * 10_000n + effective;
    if (dividend < divisor) {
      expect(() => simulatedSwap(x, y, offered, 1n, fee)).toThrow("below order minimum");
      continue;
    }
    const { received, nextIn, nextOut } = simulatedSwap(x, y, offered, 1n, fee);
    expect(received * divisor).toBeLessThanOrEqual(dividend);
    expect((received + 1n) * divisor).toBeGreaterThan(dividend);
    expect(nextIn - x).toBe(offered);
    expect(nextOut + received).toBe(y);
    expect(nextIn * nextOut).toBeGreaterThanOrEqual(x * y);
    expect(() => simulatedSwap(x, y, offered, received + 1n, fee)).toThrow("below order minimum");
  }
});
