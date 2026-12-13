import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { Diagnostics } from "../scripts/remote-preprod-diagnostics.js";
import { ProviderError } from "../scripts/remote-preprod-provider.js";

describe("unsigned preflight diagnostics", () => {
  it("keeps the failed RPC phase even if Mesh wraps an error", async () => {
    for (const error of [new ProviderError("Authorization: fixture-token"), new Error("SDK fixture-token"), {
      get message() { throw new Error("must never inspect arbitrary exceptions"); },
    }]) {
      const diag = new Diagnostics();
      diag.enter("MINT_ORACLE");
      diag.mark("BUILD");
      await expect(diag.evaluate(async () => { throw error; })).rejects.toBe(error);
      expect(diag.failure()).toBe("M11_MINT_ORACLE_BUILD_RPC Preflight failed at this checkpoint.");
    }
  });

  it("only emits known codes and clears RPC state on success", async () => {
    const diag = new Diagnostics();
    diag.enter("MINT_VAULT");
    diag.mark("FINAL_EVALUATION");
    await diag.evaluate(async () => true);
    diag.mark("FINAL_BUDGET");
    expect(diag.failure()).toMatch(/^M11_MINT_VAULT_FINAL_BUDGET /);
    diag.enter("fixture-secret" as never);
    diag.mark("header\nfixture-secret" as never);
    expect(diag.failure()).toBe("M11_UNKNOWN_UNKNOWN Preflight failed at this checkpoint.");
  });

  it("isolates CLI output from credentials and malformed out-refs", () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/remote-preprod.ts", ".", "--diagnostic-fd3"], {
      env: { PATH: process.env.PATH, DEMETER_BLOCKFROST_API_KEY: "fixture-token", PREPROD_VAULT_SEED: "fixture-private" },
      stdio: ["ignore", "pipe", "pipe", "pipe"], encoding: "utf8",
    });
    expect(result.status).toBe(78);
    expect(result.output.slice(1).join("")).toBe("M11_RESERVATIONS_CHECK Preflight failed at this checkpoint.\n");
  }, 15000);

  it("redacts shell paths and environment values before invoking any provider", () => {
    const result = spawnSync("bash", ["../scripts/m11-preprod-remote.sh", "fixture-out", "missing-secret-path", "fixture-date"], {
      env: { PATH: process.env.PATH, DEMETER_BLOCKFROST_API_KEY: "fixture-token" }, encoding: "utf8",
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toBe("M11_PATHS Preflight failed at this checkpoint.\n");
  });
});
