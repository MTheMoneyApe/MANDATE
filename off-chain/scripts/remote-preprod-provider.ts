import { castProtocol, deserializeAddress, type Action, type UTxO } from "@meshsdk/core";

const origin = "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0";
export type Json = Record<string, unknown>;
export type Ref = UTxO["input"];

export function object(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid JSON object");
  return value as Json;
}

export function natural(value: unknown, label: string, minimum = 0): number {
  if (typeof value !== "string" && typeof value !== "number") throw new Error(`Invalid ${label}`);
  const num = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(num) || num < minimum) {
    throw new Error(`Invalid ${label}`);
  }
  return num;
}

export function reference(value: string): Ref {
  const match = /^([a-f0-9]{64})#(0|[1-9][0-9]{0,4})$/.exec(value);
  if (!match || Number(match[2]) > 65535) throw new Error("Invalid transaction out-ref");
  return { txHash: match[1], outputIndex: Number(match[2]) };
}

export const refKey = (ref: Ref) => `${ref.txHash}#${ref.outputIndex}`;

export function reserved(refs: Record<string, Ref>) {
  if (Object.keys(refs).length !== 7 || new Set(Object.values(refs).map(refKey)).size !== 7) {
    throw new Error("Seven distinct out-refs are required");
  }
}

export function paymentKey(address: string): string {
  const key = address.startsWith("addr_test1") && deserializeAddress(address).pubKeyHash;
  if (!key || !/^[a-f0-9]{56}$/.test(key)) throw new Error("Expected a testnet payment-key address");
  return key;
}

export function pureAda(row: Json, input: Ref, address: string): UTxO {
  const amount = Array.isArray(row.amount) ? row.amount : [];
  const asset = amount.length === 1 ? object(amount[0]) : {};
  if (row.address !== address || row.tx_hash !== input.txHash || row.output_index !== input.outputIndex ||
      row.reference_script_hash !== null || row.data_hash !== null || row.inline_datum !== null ||
      asset.unit !== "lovelace" || typeof asset.quantity !== "string" ||
      !/^[1-9]\d{0,16}$/.test(asset.quantity) || BigInt(asset.quantity) > 45_000_000_000_000_000n) {
    throw new Error("Reserved UTxO must be owned by the expected address and contain only ADA");
  }
  return { input, output: { address, amount: [{ unit: "lovelace", quantity: asset.quantity }] } };
}

export function protocol(raw: Json, epoch: number, onModels?: () => void) {
  if (natural(raw.epoch, "protocol epoch") !== epoch || natural(raw.protocol_major_ver, "protocol era") < 9) {
    throw new Error("Protocol parameters do not match the live epoch");
  }
  function decimal(key: string) {
    if (typeof raw[key] !== "string" && typeof raw[key] !== "number") throw new Error(`Invalid ${key}`);
    const value = Number(raw[key]);
    if (!/^\d+(?:\.\d+)?$/.test(String(raw[key])) || !Number.isFinite(value) || value <= 0) {
      throw new Error(`Invalid ${key}`);
    }
    return value;
  }
  const coinsPerUtxoSize = natural(raw.coins_per_utxo_size, "coins per UTxO byte", 1);
  const measured = {
    epoch, coinsPerUtxoSize,
    maxTxSize: natural(raw.max_tx_size, "max transaction size", 1),
    maxValSize: natural(raw.max_val_size, "max value size", 1),
    minFeeA: natural(raw.min_fee_a, "linear fee coefficient", 1),
    minFeeB: natural(raw.min_fee_b, "constant fee", 1),
    collateralPercent: natural(raw.collateral_percent, "collateral percentage", 1),
    maxCollateralInputs: natural(raw.max_collateral_inputs, "max collateral inputs", 1),
    maxTxExMem: String(natural(raw.max_tx_ex_mem, "max transaction memory", 1)),
    maxTxExSteps: String(natural(raw.max_tx_ex_steps, "max transaction CPU", 1)),
    priceMem: decimal("price_mem"), priceStep: decimal("price_step"),
    minFeeRefScriptCostPerByte: decimal("min_fee_ref_script_cost_per_byte"),
  };
  const params = castProtocol({ ...measured });
  onModels?.();
  const models = object(raw.cost_models_raw);
  const costModels: number[][] = ["PlutusV1", "PlutusV2", "PlutusV3"].map((name) => {
    const list = models[name];
    if (!Array.isArray(list) || !list.length || !list.every(Number.isSafeInteger)) {
      throw new Error(`Missing ordered cost model: ${name}`);
    }
    return list;
  });
  return { params, costModels, measured };
}

export function mintBudget(memory: unknown, steps: unknown): Omit<Action, "data"> {
  return { tag: "MINT", index: 0, budget: {
    mem: natural(memory, "mint memory", 1), steps: natural(steps, "mint CPU", 1),
  } };
}

export function blockfrostBudget(raw: unknown) {
  const envelope = object(raw);
  if ("error" in envelope) throw new Error("Evaluation rejected");
  const response = envelope.result;
  if (Array.isArray(response)) return ogmiosBudget(response);
  const legacy = object(response);
  if ("EvaluationFailure" in legacy) throw new Error("Evaluation failed");
  const result = object(legacy.EvaluationResult);
  if (Object.keys(result).length !== 1) throw new Error("Expected exactly one evaluated mint redeemer");
  const unit = object(result["mint:0"]);
  return mintBudget(unit.memory, unit.steps);
}

const ogmiosOrigin = "https://cardano-preprod-v6.ogmios-m1.dmtr.host";

function credential(key: string) {
  if (!/^[!-~]+$/.test(key)) throw new Error("Invalid Demeter credential");
  return key;
}

export class ProviderError extends Error {}

// One process, one serial queue across both services. Never retry a failed evaluation.
let nextRequest = 0;
async function request(url: string, options: RequestInit, service: string): Promise<unknown> {
  const wait = Math.max(0, nextRequest - performance.now());
  nextRequest = performance.now() + wait + 1100;
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  try {
    const res = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new ProviderError(`${service} HTTP ${res.status}`);
    return await res.json();
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(`${service} unavailable or invalid JSON`);
  }
}

export class BlockfrostReader {
  readonly #auth: Record<string, string>;

  constructor(key: string, header = "dmtr-api-key") {
    if (header !== "project_id" && header !== "dmtr-api-key") throw new Error("Invalid Demeter auth header");
    this.#auth = { [header]: credential(key) };
  }

  get(path: string) {
    return request(origin + path, { headers: this.#auth }, "Demeter Blockfrost");
  }

  async verifyNetwork() {
    const genesis = object(await this.get("/genesis"));
    if (genesis.network_magic !== 1) throw new ProviderError("Expected Preprod network magic 1");
  }

  async utxos(address: string, refs: Ref[]) {
    const wanted = new Map(refs.map((ref) => [refKey(ref), ref]));
    const hits: UTxO[] = [];
    for (let page = 1; page <= 50; page++) {
      const result = await this.get(`/addresses/${encodeURIComponent(address)}/utxos?count=100&page=${page}`);
      if (!Array.isArray(result)) throw new Error("Invalid Blockfrost UTxO list");
      for (const raw of result) {
        const row = object(raw);
        const key = `${row.tx_hash}#${row.output_index}`;
        const ref = wanted.get(key);
        if (ref) {
          hits.push(pureAda(row, ref, address));
          wanted.delete(key);
        }
      }
      if (!wanted.size) return hits;
      if (result.length < 100) break;
    }
    throw new Error("Reserved UTxO is absent from the queried unspent set");
  }

  async evaluateTx(cbor: string) {
    const raw = await request(origin + "/utils/txs/evaluate/utxos?version=6", {
      method: "POST",
      headers: { ...this.#auth, "Content-Type": "application/json" },
      body: JSON.stringify({ cbor, additionalUtxoSet: [] }),
    }, "Blockfrost evaluation");
    return [blockfrostBudget(raw)];
  }
}

export function ogmiosBudget(result: unknown) {
  if (!Array.isArray(result) || result.length !== 1) throw new Error("Expected one Ogmios redeemer");
  const row = object(result[0]);
  const validator = object(row.validator);
  const budget = object(row.budget);
  if (validator.purpose !== "mint" || validator.index !== 0) throw new Error("Unexpected Ogmios redeemer");
  return mintBudget(budget.memory, budget.cpu);
}

export class OgmiosEvaluator {
  readonly #key: string;

  constructor(key: string) {
    this.#key = credential(key);
  }

  private async rpc(method: "queryNetwork/tip" | "evaluateTransaction", params: Json = {}) {
    const body = JSON.stringify({ jsonrpc: "2.0", method, params, id: "mandate-preflight" });
    const res = object(await request(ogmiosOrigin, {
      method: "POST",
      headers: { "Content-Type": "application/json", "dmtr-api-key": this.#key },
      body,
    }, "Demeter Ogmios"));
    if (res.jsonrpc !== "2.0" || res.id !== "mandate-preflight" || "error" in res ||
        ("method" in res && res.method !== method) || !("result" in res)) {
      throw new ProviderError("Ogmios JSON-RPC rejected request");
    }
    return res.result;
  }

  async verifyTip(reader: BlockfrostReader) {
    const tip = object(await this.rpc("queryNetwork/tip"));
    if (typeof tip.id !== "string" || !/^[a-f0-9]{64}$/.test(tip.id)) throw new Error("Invalid Ogmios tip");
    const slot = natural(tip.slot, "tip slot", 1);
    const block = object(await reader.get(`/blocks/${tip.id}`));
    const time = natural(block.time, "Ogmios block time", 1) * 1000;
    if (block.hash !== tip.id || block.slot !== slot || Date.now() - time > 300_000 ||
        time > Date.now() + 10_000) throw new Error("Ogmios does not match a fresh block on Blockfrost Preprod");
    return { id: tip.id, slot };
  }

  async evaluateTx(cbor: string) {
    return [ogmiosBudget(await this.rpc("evaluateTransaction", { transaction: { cbor } }))];
  }
}
