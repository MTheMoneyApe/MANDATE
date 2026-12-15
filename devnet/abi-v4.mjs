// Run only the serial ABI v4 suite against a local Yaci DevKit.
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const port = process.env.YACI_STORE_PORT ?? "8080";
if (!/^\d{1,5}$/.test(port)) throw Error("Invalid Yaci Store port");
const indexer = `http://127.0.0.1:${port}/api/v1/`;
for (let i = 0; i < 60; i++) {
  const block = await fetch(indexer + "blocks/latest", {
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  })
    .then((r) => r.json())
    .catch(() => null);
  if (Number.isSafeInteger(block?.slot) && Math.abs(Date.now() / 1000 - block.time) < 15) break;
  if (i === 59) throw Error("Start Yaci with --enable-yaci-store first");
  await delay(1000);
}
const result = spawnSync(
  "npm",
  ["test", "--", "src/vault/abi-v4-e2e.test.ts", "--no-file-parallelism"],
  {
    cwd: new URL("../off-chain/", import.meta.url),
    stdio: "inherit",
    env: { ...process.env, M11G8_YACI: indexer },
  },
);
process.exitCode = result.status ?? 1;
