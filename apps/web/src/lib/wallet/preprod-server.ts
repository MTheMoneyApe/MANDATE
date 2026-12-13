// Route handlers only. Never return the reader or its credentials to the browser.
export function preprodReader() {
  const type = process.env.CARDANO_PROVIDER_TYPE?.toLowerCase();
  if (type !== "demeter" && type !== "blockfrost") return null;
  const demeter = type === "demeter";
  const key = (demeter ? process.env.DEMETER_BLOCKFROST_API_KEY : process.env.BLOCKFROST_PREPROD_API_KEY)?.trim();
  const header = demeter ? process.env.DEMETER_BLOCKFROST_HEADER ?? "dmtr-api-key" : "project_id";
  if (!key || !/^[!-~]+$/.test(key) || !["project_id", "dmtr-api-key"].includes(header)) return null;
  const base = demeter
    ? "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0"
    : "https://cardano-preprod.blockfrost.io/api/v0";
  const headers = { [header]: key };
  let last = 0;
  async function get(path: string) {
    const delay = last + 1100 - Date.now();
    if (demeter && delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    last = Date.now();
    return fetch(base + path, {
      headers, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  }
  async function network() {
    const genesis = await get("/genesis");
    if (!genesis.ok || (await genesis.json()).network_magic !== 1) throw new Error("Unverified genesis");
    const latest = await get("/blocks/latest");
    if (!latest.ok) throw new Error("Tip unavailable");
    const { slot, time, hash } = await latest.json();
    const tipTimeMs = time * 1000;
    if (!Number.isSafeInteger(slot) || slot <= 0 || !Number.isSafeInteger(time) || time <= 0 ||
        !Number.isSafeInteger(tipTimeMs) || tipTimeMs > Date.now() + 10000 ||
        typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid tip");
    return { slot, tipTimeMs, stale: Date.now() - tipTimeMs > 180000 };
  }
  return { provider: type + "-preprod", get, network };
}
