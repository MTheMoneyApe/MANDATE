import { deserializePlutusData } from "@meshsdk/core-cst";
import { validateDiscoveredVaultUtxo, type VerifiedDeploymentManifest } from "./vault-validator";

// Read-only projection of Idle datums. Never use as a complete datum or signing input.
function fields(value: unknown, length: number, tag = 0n) {
  const node = value as { constructor: bigint; fields: { items: unknown[] } };
  if (node?.constructor !== tag || node.fields?.items?.length !== length) throw Error("Unexpected constructor");
  return node.fields.items;
}
function natural(value: unknown) {
  if (typeof value !== "bigint" || value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Invalid counter");
  return Number(value);
}

export function observeIdle(row: {
  tx_hash: string; output_index: number; address: string; inline_datum: string;
  amount: { unit: string; quantity: string }[];
}, manifest: VerifiedDeploymentManifest, name: string) {
  try {
    if (row.address !== manifest.vaultScriptAddress || !/^[a-f0-9]{64}$/.test(row.tx_hash) ||
        !Number.isSafeInteger(row.output_index) || row.output_index < 0 ||
        !/^[a-f0-9]{64}$/.test(name) ||
        !row.amount.some(a => a.unit === manifest.threadNftPolicyId + name && a.quantity === "1") ||
        typeof row.inline_datum !== "string" || !/^(?:[a-f0-9]{2}){1,16384}$/.test(row.inline_datum)) return null;
    const d = fields(deserializePlutusData(row.inline_datum).toCore(), 12);
    fields(d[10], 0);
    const [key] = fields(d[1], 1);
    if (!(key instanceof Uint8Array) || key.length !== 28) return null;
    const policy = fields(d[3], 15);
    const last = d[11] as { constructor: bigint };
    const lastEnd = last.constructor === 0n ? natural(fields(last, 1)[0]) : null;
    if (lastEnd === null) fields(last, 0, 1n);
    const nonce = natural(d[6]);
    const policyVersion = natural(d[4]);
    const check = validateDiscoveredVaultUtxo({
      address: row.address, txHash: row.tx_hash, outputIndex: row.output_index, assets: row.amount,
      inlineDatum: {
        version: natural(d[0]), owner: { type: "VerificationKey", hash: Buffer.from(key).toString("hex") },
        policy: { max_trade_bps: natural(policy[13]), cooldown_ms: natural(policy[14]) },
        nonce, policy_version: policyVersion, lovelace_used: String(natural(d[9])),
        status: { tag: "Idle" }, last_execution_end_ms: lastEnd,
      },
    }, manifest);
    return check.valid ? { nonce, policyVersion, ref: row.tx_hash + "#" + row.output_index } : null;
  } catch {
    return null;
  }
}
