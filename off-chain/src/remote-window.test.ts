import { TxBuilder } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { Diagnostics } from "../scripts/remote-preprod-diagnostics.js";
import { checkWindow } from "../scripts/remote-window.js";

describe("synthetic Preprod window using Mesh slot conversion", () => {
  const builder = new TxBuilder({ network: "preprod" });
  const start = Date.parse("2026-12-13T18:00:00Z");
  it.each([
    [start + 1, start + 500, "ALIGNMENT"],
    [start, start - 1, "FUTURE"],
    [start, start + 60000, "EXPIRED"],
  ] as const)("classifies %s at %s as %s", (observed, now, reason) => {
    const diag = new Diagnostics();
    const lines: string[] = [];
    expect(() => checkWindow(builder, observed, now, diag, line => lines.push(line))).toThrow();
    expect(diag.failure().split(" ")[0]).toBe("M11_WINDOW_START_" + reason);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^M11_TIMING observedMs=\d+ currentMs=\d+ lowerSlot=\d+ upperSlot=\d+ currentSlot=\d+ elapsedMs=-?\d+ remainingSlots=-?\d+ alignedMs=\d+$/);
    expect(lines[0]).toContain(`elapsedMs=${now - observed} remainingSlots=${60 - Math.floor((now - start) / 1000)} `);
  });
  it.each([0, 59999])("keeps the original 60 slots at offset %i", offset => {
    const result = checkWindow(builder, start, start + offset, new Diagnostics(), () => {});
    expect(result).toEqual({ lower: 141501600, upper: 141501660 });
  });
  it("does not print invalid input", () => {
    const lines: string[] = [];
    expect(() => checkWindow(builder, NaN, start, new Diagnostics(), line => lines.push(line))).toThrow();
    expect(lines).toEqual([]);
  });
});
