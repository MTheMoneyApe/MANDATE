import { afterEach, expect, it, vi } from "vitest";
import { preprodReader } from "./preprod-server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function reader() {
  vi.stubEnv("CARDANO_PROVIDER_TYPE", "demeter");
  vi.stubEnv("DEMETER_BLOCKFROST_API_KEY", "fixture-key");
  vi.stubEnv("DEMETER_BLOCKFROST_HEADER", "dmtr-api-key");
  return preprodReader()!;
}

it("does not fall back to another provider or accept arbitrary auth headers", () => {
  reader();
  vi.stubEnv("DEMETER_BLOCKFROST_HEADER", "authorization");
  expect(preprodReader()).toBeNull();
  vi.stubEnv("DEMETER_BLOCKFROST_HEADER", "project_id");
  vi.stubEnv("DEMETER_BLOCKFROST_API_KEY", "");
  expect(preprodReader()).toBeNull();
});

it("stops at a wrong genesis before reading wallet data", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ network_magic: 2 }));
  vi.stubGlobal("fetch", request);
  await expect(reader().network()).rejects.toThrow("genesis");
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([0, 181, -60, null])("checks tip age %s and isolates server credentials", async age => {
  vi.useFakeTimers();
  const request = vi.fn().mockResolvedValueOnce(Response.json({ network_magic: 1 }))
    .mockResolvedValueOnce(Response.json({
      time: age === null ? undefined : Math.floor(Date.now()/1000) - age,
      slot: 123, hash: "ab".repeat(32),
    }));
  vi.stubGlobal("fetch", request);
  const api = reader();
  const check = age === null || age < 0
    ? expect(api.network()).rejects.toThrow("tip")
    : expect(api.network()).resolves.toMatchObject({ stale: age > 180 });
  await vi.advanceTimersByTimeAsync(1200);
  await check;
  expect(request.mock.calls[0][0]).toBe("https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0/genesis");
  expect(request.mock.calls[0][1]).toMatchObject({ headers: { "dmtr-api-key": "fixture-key" }, redirect: "error" });
  expect(JSON.stringify(api)).not.toContain("fixture-key");
});
