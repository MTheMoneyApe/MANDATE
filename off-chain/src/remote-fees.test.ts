import { describe, expect, it } from "vitest";
import { minimumFee } from "../scripts/witness-fee.js";
import { spawnSync } from "node:child_process";

const epoch = { minFeeA: 44, minFeeB: 155381, priceMem: 0.0577, priceStep: 7.21e-5 };
describe("historical arithmetic only (no WSL2 files)", () => {
  it.each([
    [14698, 0, 0, 806757],
    [3232, 0, 0, 302253],
    [2711, 0, 0, 279329],
    [3610, 283923, 106029723, 342913],
    [15418, 647359, 243937730, 893378],
  ])("reconciles reported %i unsigned bytes with the measured fixture delta", (bytes, m, s, fee) => {
    expect(minimumFee(epoch, bytes + 106, BigInt(m), BigInt(s))).toBe(BigInt(fee));
    expect(minimumFee(epoch, bytes + 128, BigInt(m), BigInt(s))).toBe(BigInt(fee + 968));
  });

  it("ceilings the sum once, including exact boundaries and exponent notation", () => {
    const p = { minFeeA: 1, minFeeB: 1, priceMem: 0.1, priceStep: 1e-7 };
    expect(minimumFee(p, 1, 1n, 9000000n)).toBe(3n);
    expect(minimumFee(p, 1, 1n, 9000001n)).toBe(4n);
    expect(minimumFee(p, 1, 1n, 1n)).toBe(3n);
    expect(() => minimumFee(p, 1, -1n, 1n)).toThrow();
    expect(() => minimumFee({ ...p, priceStep: NaN }, 1, 1n, 1n)).toThrow();
  });

  it("keeps paths, environment and exception details out of diagnostics", () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/verify-historical.ts", "fixture-private"], {
      encoding: "utf8", env: { PATH: process.env.PATH, DEMETER_BLOCKFROST_API_KEY: "fixture-private-key" },
    });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toBe("M11_MANIFEST Verification failed.\n");
  }, 15000);
});
