import type { UTxO } from "@meshsdk/core";

import {
  type VaultDeployment,
  type VaultPolicy,
  valueOf,
  vaultState,
} from "../vault/builders.js";
import {
  type AssetId,
  assetUnit,
  type Credential,
  minswapV2AdapterDeployment,
  type OracleFormat,
  type PendingOrder,
  type VaultSettings,
} from "../vault/minswap-adapter.js";
import {
  ceilQuote,
  type FeedObservation,
  parseOracleUtxoObservation,
} from "../vault/oracle.js";

export const PREPROD_NETWORK_MAGIC = 1;
export const DEFAULT_BLOCKFROST_PREPROD_URL = "https://cardano-preprod.blockfrost.io/api/v0";

export type VaultStatus =
  | { kind: "Idle" }
  | { kind: "PendingRebalance"; order: PendingOrder };

export type VaultInspection = {
  utxo: UTxO;
  ownerPkh: string;
  agentPkh?: string;
  policy: VaultPolicy;
  policyVersion: bigint;
  nonce: bigint;
  lastRebalanceDay: bigint;
  tradesToday: bigint;
  dailyVolumeLovelace: bigint;
  status: VaultStatus;
  lastRebalanceUpperMs?: bigint;
  balances: Record<string, bigint>;
};

export type RebalanceProposal = {
  action: "REBALANCE" | "HOLD";
  amountIn: bigint;
  expectedMinOut: bigint;
  batcherFeeLovelace: bigint;
  orderDepositLovelace: bigint;
  orderLifetimeMs?: bigint;
  reason?: string;
};

export type KeeperDecision =
  | {
      action: "SubmitRebalance";
      proposal: RebalanceProposal;
      minAllowedOut: bigint;
      oracleObservation: FeedObservation;
      reason: string;
    }
  | {
      action: "SettleRebalance";
      order: PendingOrder;
      received: bigint;
      postDeadline: boolean;
      adapterUtxos: UTxO[];
      reason: string;
    }
  | {
      action: "CancelRebalance";
      order: PendingOrder;
      postDeadline: true;
      adapterUtxos: UTxO[];
      reason: string;
    }
  | {
      action: "HOLD";
      reason: string;
    };

export type EvaluateKeeperInput = {
  vault: VaultInspection;
  adapterUtxos: UTxO[];
  oracleObservation: FeedObservation | null;
  oracleError?: string;
  proposal?: RebalanceProposal | null;
  settings?: VaultSettings;
  nowMs: bigint;
};

export type PreprodBlockTip = {
  hash: string;
  slot: number;
  timeMs: bigint;
  epoch: number;
};

export type KeeperCycleReport = {
  network: "preprod";
  networkMagic: 1;
  dryRun: boolean;
  tip: PreprodBlockTip;
  vaultOutRef: string;
  vaultStatus: VaultStatus["kind"];
  oracleObservedAtMs: string | null;
  adapterUtxoCount: number;
  decision: KeeperDecision;
};

export type KeeperSubmitGuard = {
  submit: boolean;
  submitEnv?: string;
  network: string;
  apiKey?: string;
  hasSigningKey: boolean;
};

/** Hard-reject any network other than Cardano Preprod. */
export function assertPreprodNetwork(network: string): void {
  const normalized = network.trim().toLowerCase();
  if (normalized !== "preprod") {
    throw new Error(
      `Refusing to run keeper on non-Preprod network "${network}": Mainnet and other networks are unconditionally rejected`,
    );
  }
}

/** Hard-reject any Blockfrost URL that is not an HTTPS Preprod endpoint. */
export function assertPreprodBlockfrostUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid Blockfrost URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Blockfrost Preprod URL must use HTTPS (got ${parsed.protocol})`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host.includes("mainnet") || host.includes("preview") || !host.includes("preprod")) {
    throw new Error(
      `Refusing non-Preprod Blockfrost endpoint "${parsed.origin}": Mainnet and non-Preprod hosts are rejected`,
    );
  }
  return parsed.toString().replace(/\/+$/, "");
}

/** Verify Blockfrost `/genesis` reports Preprod network_magic === 1. */
export function assertPreprodGenesis(genesis: unknown): void {
  if (!genesis || typeof genesis !== "object" || Array.isArray(genesis)) {
    throw new Error("Invalid Blockfrost /genesis payload");
  }
  const magic = (genesis as Record<string, unknown>).network_magic;
  if (magic !== PREPROD_NETWORK_MAGIC) {
    throw new Error(
      `Refusing non-Preprod chain: expected genesis.network_magic === ${PREPROD_NETWORK_MAGIC}, got ${String(magic)}`,
    );
  }
}

/** Validate preconditions for `--submit` mode while unconditionally rejecting Mainnet. */
export function assertSubmitAllowed(guard: KeeperSubmitGuard): void {
  assertPreprodNetwork(guard.network);
  if (!guard.submit) return;
  if (guard.submitEnv?.trim() !== "1") {
    throw new Error(
      "Refusing --submit without explicit MANDATE_KEEPER_SUBMIT=1 environment opt-in",
    );
  }
  if (!guard.apiKey?.trim()) {
    throw new Error("Missing BLOCKFROST_PREPROD_API_KEY required for --submit");
  }
  if (!guard.hasSigningKey) {
    throw new Error(
      "Missing keeper signing key: set MANDATE_KEEPER_SKEY_CBOR_HEX or MANDATE_KEEPER_MNEMONIC for --submit",
    );
  }
}

type PlutusNode = {
  constructor?: bigint;
  fields?: PlutusNode[];
  int?: bigint;
  bytes?: string;
};

function asFields(node: object): PlutusNode[] {
  const n = node as PlutusNode;
  if (!Array.isArray(n.fields)) throw new Error("Expected constructor fields in VaultDatum");
  return n.fields;
}

function asInt(node: object): bigint {
  const n = node as PlutusNode;
  if (typeof n.int !== "bigint") throw new Error("Expected integer in VaultDatum");
  return n.int;
}

function asBytes(node: object): string {
  const n = node as PlutusNode;
  if (typeof n.bytes !== "string") throw new Error("Expected bytes in VaultDatum");
  return n.bytes;
}

function asCredential(node: object): Credential {
  const n = node as PlutusNode;
  const fields = asFields(n);
  if (n.constructor === 0n) return { kind: "key", hash: asBytes(fields[0]) };
  if (n.constructor === 1n) return { kind: "script", hash: asBytes(fields[0]) };
  throw new Error("Invalid credential constructor in VaultDatum");
}

function asAsset(node: object): AssetId {
  const [policy, name] = asFields(node);
  return { policy: asBytes(policy), name: asBytes(name) };
}

/** Parse a VaultDatum v4 UTxO into a structured `VaultInspection`. */
export function inspectVaultUtxo(deployment: VaultDeployment, vaultUtxo: UTxO): VaultInspection {
  const { fields, nonce } = vaultState(deployment, vaultUtxo);

  const ownerCred = asCredential(fields[1]);
  if (ownerCred.kind !== "key") {
    throw new Error("VaultDatum owner must be a VerificationKey credential");
  }

  const policyFields = asFields(fields[3]);
  const oracleFields = asFields(policyFields[0]);
  const policy: VaultPolicy = {
    oracle: {
      policy: asBytes(oracleFields[0]),
      name: asBytes(oracleFields[1]),
      script: asBytes(oracleFields[2]),
      updater: asCredential(oracleFields[3]),
      offer: asAsset(oracleFields[4]),
      ask: asAsset(oracleFields[5]),
      offerDecimals: asInt(oracleFields[6]),
      askDecimals: asInt(oracleFields[7]),
    },
    adapterScript: asBytes(policyFields[1]),
    orderScript: asBytes(policyFields[2]),
    maxOracleAgeMs: asInt(policyFields[3]),
    maxValidityMs: asInt(policyFields[4]),
    maxOrderLifetimeMs: asInt(policyFields[5]),
    maxSlippageBps: asInt(policyFields[6]),
    maxTradesPerDay: asInt(policyFields[7]),
    maxTradeLovelace: asInt(policyFields[8]),
    maxDailyLovelace: asInt(policyFields[9]),
    maxBatcherFeeLovelace: asInt(policyFields[10]),
    maxOrderDepositLovelace: asInt(policyFields[11]),
    minVaultLovelace: asInt(policyFields[12]),
    maxTradeBps: asInt(policyFields[13]),
    cooldownMs: asInt(policyFields[14]),
  };

  const agentOpt = fields[5] as PlutusNode;
  let agentPkh: string | undefined;
  if (agentOpt.constructor === 0n && agentOpt.fields?.length) {
    const inner = asFields(agentOpt.fields[0]);
    if (inner.length > 0) agentPkh = asBytes(inner[0]);
  }

  const statusNode = fields[10] as PlutusNode;
  let status: VaultStatus;
  if (statusNode.constructor === 0n) {
    status = { kind: "Idle" };
  } else if (statusNode.constructor === 1n && statusNode.fields?.length === 1) {
    const f = asFields(statusNode.fields[0]);
    if (f.length !== 9) throw new Error("Invalid PendingOrder v4 datum");
    status = {
      kind: "PendingRebalance",
      order: {
        orderId: asBytes(f[0]),
        assetIn: asAsset(f[1]),
        amountIn: asInt(f[2]),
        expectedMinOut: asInt(f[3]),
        deadline: asInt(f[4]),
        nonce: asInt(f[5]),
        oracleSequence: asInt(f[6]),
        batcherFeeLovelace: asInt(f[7]),
        orderDepositLovelace: asInt(f[8]),
      },
    };
  } else {
    throw new Error("Invalid VaultStatus constructor");
  }

  const lastUpperOpt = fields[11] as PlutusNode;
  const lastRebalanceUpperMs =
    lastUpperOpt.constructor === 0n && lastUpperOpt.fields?.length
      ? asInt(lastUpperOpt.fields[0])
      : undefined;

  return {
    utxo: vaultUtxo,
    ownerPkh: ownerCred.hash,
    agentPkh,
    policy,
    policyVersion: asInt(fields[4]),
    nonce,
    lastRebalanceDay: asInt(fields[7]),
    tradesToday: asInt(fields[8]),
    dailyVolumeLovelace: asInt(fields[9]),
    status,
    lastRebalanceUpperMs,
    balances: valueOf(vaultUtxo),
  };
}

/** Find the active vault UTxO holding the deployment's Thread NFT. */
export function discoverVaultUtxo(deployment: VaultDeployment, utxos: UTxO[]): UTxO | undefined {
  return utxos.find(
    (u) =>
      u.output.address === deployment.address &&
      Boolean(u.output.plutusData) &&
      u.output.amount.some(({ unit, quantity }) => unit === deployment.unit && quantity === "1"),
  );
}

/**
 * Discover and parse the active oracle UTxO for a vault's policy, supporting both
 * native Charli3 (`Charli3FeedV1`, direct and wrapped) and `MandateFeedV1`.
 */
export function discoverOracleObservation(
  oracleUtxos: UTxO[],
  policy: VaultPolicy,
  format: OracleFormat = "Charli3FeedV1",
): { utxo: UTxO; observation: FeedObservation } | null {
  const expectedUnit = policy.oracle.policy + policy.oracle.name;
  const candidates = expectedUnit
    ? oracleUtxos.filter(
        (u) =>
          Boolean(u.output.plutusData) &&
          u.output.amount.some(({ unit, quantity }) => unit === expectedUnit && BigInt(quantity) >= 1n),
      )
    : oracleUtxos.filter((u) => Boolean(u.output.plutusData));

  let best: { utxo: UTxO; observation: FeedObservation } | null = null;
  for (const utxo of candidates) {
    try {
      const observation = parseOracleUtxoObservation(utxo, policy.oracle, format);
      if (!best || observation.observedAtMs > best.observation.observedAtMs) {
        best = { utxo, observation };
      }
    } catch {
      // Ignore unrelated or malformed UTxOs at the oracle script address.
    }
  }
  return best;
}

/** Compute the ADA-equivalent charge for an offered trade amount (matches on-chain `vault.ak`). */
function computeTradeChargeLovelace(
  amountIn: bigint,
  offerUnit: string,
  obs: FeedObservation,
): bigint {
  if (offerUnit === "lovelace") return amountIn;
  const n = amountIn * obs.numerator * 10n ** obs.askDecimals;
  const d = obs.denominator * 10n ** obs.offerDecimals;
  return (n + d - 1n) / d;
}

/**
 * Pure keeper state-machine evaluator:
 * - `PendingRebalance`:
 *   - `SettleRebalance` when valid `ask` proceeds >= `expectedMinOut` are present at
 *     `minswap_v2_adapter` (including **post-deadline** settle per Step 2).
 *   - `CancelRebalance` when `nowMs >= order.deadline` and no valid `ask` proceeds are present.
 *   - `HOLD` while awaiting batcher fill prior to `order.deadline`.
 * - `Idle`:
 *   - `SubmitRebalance` when protocol is unpaused, oracle is fresh, and proposal passes
 *     batcher fee, slippage, balance, cooldown, and daily/per-trade policy checks.
 *   - `HOLD` otherwise.
 */
export function evaluateKeeperDecision(input: EvaluateKeeperInput): KeeperDecision {
  const { vault, adapterUtxos, oracleObservation, oracleError, proposal, settings, nowMs } = input;
  const { policy } = vault;

  if (vault.status.kind === "PendingRebalance") {
    const order = vault.status.order;
    const postDeadline = nowMs >= order.deadline;
    const askUnit = assetUnit(policy.oracle.ask);

    const totalAdapterLovelace = adapterUtxos.reduce(
      (acc, u) => acc + (valueOf(u).lovelace ?? 0n),
      0n,
    );

    if (adapterUtxos.length > 0) {
      if (askUnit === "lovelace") {
        const received =
          totalAdapterLovelace > order.orderDepositLovelace
            ? totalAdapterLovelace - order.orderDepositLovelace
            : 0n;
        if (received >= order.expectedMinOut) {
          return {
            action: "SettleRebalance",
            order,
            received,
            postDeadline,
            adapterUtxos,
            reason: postDeadline
              ? "Valid ADA ask proceeds present at adapter post-deadline; settling rebalance"
              : "Valid ADA ask proceeds present at adapter; settling rebalance",
          };
        }
      } else {
        const totalAdapterAsk = adapterUtxos.reduce(
          (acc, u) => acc + (valueOf(u)[askUnit] ?? 0n),
          0n,
        );
        if (
          totalAdapterAsk >= order.expectedMinOut &&
          totalAdapterLovelace >= order.orderDepositLovelace
        ) {
          return {
            action: "SettleRebalance",
            order,
            received: totalAdapterAsk,
            postDeadline,
            adapterUtxos,
            reason: postDeadline
              ? "Valid ask token proceeds present at adapter post-deadline; settling rebalance"
              : "Valid ask token proceeds present at adapter; settling rebalance",
          };
        }
      }
    }

    if (postDeadline) {
      return {
        action: "CancelRebalance",
        order,
        postDeadline: true,
        adapterUtxos,
        reason: "Pending order passed deadline with no valid ask proceeds at adapter",
      };
    }

    return {
      action: "HOLD",
      reason: "Pending rebalance order awaiting Minswap V2 batcher execution before deadline",
    };
  }

  // Idle vault path
  if (settings?.pauseProtocol) {
    return { action: "HOLD", reason: "Protocol is paused in VaultSettings" };
  }
  if (!oracleObservation) {
    return { action: "HOLD", reason: oracleError ?? "Oracle feed UTxO unavailable" };
  }

  const oracleAgeMs = nowMs - oracleObservation.observedAtMs;
  if (oracleAgeMs < 0n) {
    return {
      action: "HOLD",
      reason: `Oracle observation timestamp (${oracleObservation.observedAtMs}) is in the future relative to ${nowMs}`,
    };
  }
  if (oracleAgeMs > policy.maxOracleAgeMs) {
    return {
      action: "HOLD",
      reason: `Oracle observation is stale (age ${oracleAgeMs}ms > maxOracleAgeMs ${policy.maxOracleAgeMs}ms)`,
    };
  }

  if (!proposal || proposal.action !== "REBALANCE" || proposal.amountIn <= 0n) {
    return { action: "HOLD", reason: proposal?.reason ?? "No actionable rebalance proposal" };
  }

  if (proposal.batcherFeeLovelace <= 0n || proposal.batcherFeeLovelace > policy.maxBatcherFeeLovelace) {
    return {
      action: "HOLD",
      reason: `Proposal batcherFeeLovelace (${proposal.batcherFeeLovelace}) violates policy bounds (0, ${policy.maxBatcherFeeLovelace}]`,
    };
  }
  if (proposal.orderDepositLovelace < 0n || proposal.orderDepositLovelace > policy.maxOrderDepositLovelace) {
    return {
      action: "HOLD",
      reason: `Proposal orderDepositLovelace (${proposal.orderDepositLovelace}) exceeds policy maxOrderDepositLovelace (${policy.maxOrderDepositLovelace})`,
    };
  }

  if (settings) {
    if (proposal.batcherFeeLovelace > settings.globalMaxBatcherFeeLovelace) {
      return {
        action: "HOLD",
        reason: `Proposal batcherFeeLovelace (${proposal.batcherFeeLovelace}) exceeds globalMaxBatcherFeeLovelace (${settings.globalMaxBatcherFeeLovelace})`,
      };
    }
    if (!settings.authorizedOrderScripts.includes(policy.orderScript)) {
      return { action: "HOLD", reason: "Policy orderScript is not authorized in VaultSettings" };
    }
    if (!settings.authorizedAdapterScripts.includes(policy.adapterScript)) {
      return { action: "HOLD", reason: "Policy adapterScript is not authorized in VaultSettings" };
    }
  }

  if (
    vault.lastRebalanceUpperMs !== undefined &&
    nowMs < vault.lastRebalanceUpperMs + policy.cooldownMs
  ) {
    return { action: "HOLD", reason: "Vault is within rebalance cooldown window" };
  }

  const today = nowMs / 86_400_000n;
  const tradesToday = today === vault.lastRebalanceDay ? vault.tradesToday : 0n;
  const dailyVolume = today === vault.lastRebalanceDay ? vault.dailyVolumeLovelace : 0n;
  if (tradesToday >= policy.maxTradesPerDay) {
    return { action: "HOLD", reason: "Vault has reached maxTradesPerDay" };
  }

  const offerUnit = assetUnit(policy.oracle.offer);
  const offerBalance = vault.balances[offerUnit] ?? 0n;
  if (offerBalance <= 0n || proposal.amountIn > offerBalance) {
    return { action: "HOLD", reason: "Insufficient vault balance for proposed amountIn" };
  }
  if (proposal.amountIn * 10_000n > offerBalance * policy.maxTradeBps) {
    return { action: "HOLD", reason: "Proposal amountIn exceeds policy maxTradeBps" };
  }

  const charge = computeTradeChargeLovelace(proposal.amountIn, offerUnit, oracleObservation);
  if (charge > policy.maxTradeLovelace) {
    return { action: "HOLD", reason: "Proposal exceeds policy maxTradeLovelace" };
  }
  if (dailyVolume + charge > policy.maxDailyLovelace) {
    return { action: "HOLD", reason: "Proposal exceeds policy maxDailyLovelace" };
  }

  const vaultLovelace = vault.balances.lovelace ?? 0n;
  const lovelaceSpend =
    (offerUnit === "lovelace" ? proposal.amountIn : 0n) +
    proposal.batcherFeeLovelace +
    proposal.orderDepositLovelace;
  if (vaultLovelace - lovelaceSpend < policy.minVaultLovelace) {
    return { action: "HOLD", reason: "Retained vault lovelace would fall below minVaultLovelace" };
  }

  const minAllowedOut = ceilQuote(proposal.amountIn, oracleObservation, policy.maxSlippageBps);
  if (proposal.expectedMinOut < minAllowedOut) {
    return {
      action: "HOLD",
      reason: `Proposal expectedMinOut (${proposal.expectedMinOut}) is below oracle slippage floor (${minAllowedOut})`,
    };
  }

  return {
    action: "SubmitRebalance",
    proposal,
    minAllowedOut,
    oracleObservation,
    reason: "Fresh oracle and rebalance proposal satisfy all vault policy and settings checks",
  };
}

type BlockfrostUtxoRow = {
  address?: string;
  tx_hash: string;
  output_index: number;
  amount: Array<{ unit: string; quantity: string }>;
  data_hash?: string | null;
  inline_datum?: string | null;
  reference_script_hash?: string | null;
};

/** Blockfrost Preprod-only HTTP client for the keeper runner. */
export class BlockfrostPreprodClient {
  readonly baseUrl: string;
  readonly #authHeader: Record<string, string>;
  readonly #fetch: typeof fetch;

  constructor(
    apiKey: string,
    options?: {
      baseUrl?: string;
      authHeader?: "project_id" | "dmtr-api-key";
      fetchImpl?: typeof fetch;
    },
  ) {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey || !/^[!-~]+$/.test(trimmedKey)) {
      throw new Error("Invalid BLOCKFROST_PREPROD_API_KEY");
    }
    const headerName = options?.authHeader ?? "project_id";
    this.#authHeader = { [headerName]: trimmedKey };
    this.baseUrl = assertPreprodBlockfrostUrl(options?.baseUrl ?? DEFAULT_BLOCKFROST_PREPROD_URL);
    this.#fetch = options?.fetchImpl ?? fetch;
  }

  private async getJson(path: string): Promise<unknown> {
    const res = await this.#fetch(`${this.baseUrl}${path}`, {
      method: "GET",
      headers: { ...this.#authHeader },
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Blockfrost Preprod HTTP ${res.status} on ${path}`);
    }
    return res.json();
  }

  async verifyPreprodGenesis(): Promise<void> {
    const genesis = await this.getJson("/genesis");
    assertPreprodGenesis(genesis);
  }

  async getLatestBlock(): Promise<PreprodBlockTip> {
    const raw = (await this.getJson("/blocks/latest")) as Record<string, unknown> | null;
    if (!raw || typeof raw.hash !== "string" || typeof raw.slot !== "number" ||
        typeof raw.time !== "number" || typeof raw.epoch !== "number") {
      throw new Error("Invalid Blockfrost /blocks/latest response");
    }
    return {
      hash: raw.hash,
      slot: raw.slot,
      timeMs: BigInt(raw.time) * 1000n,
      epoch: raw.epoch,
    };
  }

  async getAddressUtxos(address: string): Promise<UTxO[]> {
    const utxos: UTxO[] = [];
    for (let page = 1; page <= 25; page++) {
      const raw = await this.getJson(
        `/addresses/${encodeURIComponent(address)}/utxos?count=100&page=${page}`,
      );
      if (raw === null) break;
      if (!Array.isArray(raw)) throw new Error("Invalid Blockfrost address UTxO response");
      for (const row of raw as BlockfrostUtxoRow[]) {
        utxos.push({
          input: { txHash: row.tx_hash, outputIndex: row.output_index },
          output: {
            address: row.address ?? address,
            amount: row.amount,
            dataHash: row.data_hash ?? undefined,
            plutusData: row.inline_datum ?? undefined,
            scriptHash: row.reference_script_hash ?? undefined,
          },
        });
      }
      if (raw.length < 100) break;
    }
    return utxos;
  }

  async submitTx(cborHex: string): Promise<string> {
    const res = await this.#fetch(`${this.baseUrl}/tx/submit`, {
      method: "POST",
      headers: {
        ...this.#authHeader,
        "Content-Type": "application/cbor",
      },
      body: Buffer.from(cborHex, "hex"),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Blockfrost Preprod /tx/submit HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    }
    const txHash = await res.json();
    if (typeof txHash !== "string") {
      throw new Error("Invalid Blockfrost /tx/submit response");
    }
    return txHash;
  }
}

/** Optional HTTP client to fetch a rebalance proposal from `MANDATE_QUANT_API_URL`. */
export async function fetchQuantProposal(
  apiUrl: string,
  context: {
    vaultOutRef: string;
    balances: Record<string, bigint>;
    oracleObservation: FeedObservation;
    nowMs: bigint;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<RebalanceProposal | null> {
  const endpoint = `${apiUrl.replace(/\/+$/, "")}/v1/proposals/rebalance`;
  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      vaultOutRef: context.vaultOutRef,
      balances: Object.fromEntries(
        Object.entries(context.balances).map(([k, v]) => [k, v.toString()]),
      ),
      oracle: {
        numerator: context.oracleObservation.numerator.toString(),
        denominator: context.oracleObservation.denominator.toString(),
        observedAtMs: context.oracleObservation.observedAtMs.toString(),
        sequence: context.oracleObservation.sequence.toString(),
      },
      nowMs: context.nowMs.toString(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Quant API HTTP ${res.status}`);
  }
  const raw = (await res.json()) as Record<string, unknown>;
  const action = raw.action === "REBALANCE" ? "REBALANCE" : "HOLD";
  if (action === "HOLD") {
    return {
      action: "HOLD",
      amountIn: 0n,
      expectedMinOut: 0n,
      batcherFeeLovelace: 0n,
      orderDepositLovelace: 0n,
      reason: typeof raw.reason === "string" ? raw.reason : "Quant API returned HOLD",
    };
  }
  return {
    action: "REBALANCE",
    amountIn: BigInt(String(raw.amountIn ?? "0")),
    expectedMinOut: BigInt(String(raw.expectedMinOut ?? "0")),
    batcherFeeLovelace: BigInt(String(raw.batcherFeeLovelace ?? "0")),
    orderDepositLovelace: BigInt(String(raw.orderDepositLovelace ?? "0")),
    orderLifetimeMs: raw.orderLifetimeMs !== undefined ? BigInt(String(raw.orderLifetimeMs)) : undefined,
    reason: typeof raw.reason === "string" ? raw.reason : undefined,
  };
}

/** Run a single Preprod keeper poll & evaluation cycle (never signs or submits). */
export async function runKeeperCycle(params: {
  client: BlockfrostPreprodClient;
  deployment: VaultDeployment;
  oracleAddress: string;
  oracleFormat?: OracleFormat;
  settings?: VaultSettings;
  quantApiUrl?: string;
  localProposal?: (vault: VaultInspection, obs: FeedObservation, nowMs: bigint) => RebalanceProposal | null;
  dryRun?: boolean;
  network?: string;
  nowMs?: bigint;
  fetchImpl?: typeof fetch;
}): Promise<KeeperCycleReport> {
  assertPreprodNetwork(params.network ?? "preprod");
  await params.client.verifyPreprodGenesis();

  const tip = await params.client.getLatestBlock();
  const nowMs = params.nowMs ?? tip.timeMs;

  const vaultUtxos = await params.client.getAddressUtxos(params.deployment.address);
  const vaultUtxo = discoverVaultUtxo(params.deployment, vaultUtxos);
  if (!vaultUtxo) {
    throw new Error(`No active Vault UTxO found at ${params.deployment.address} for unit ${params.deployment.unit}`);
  }
  const vault = inspectVaultUtxo(params.deployment, vaultUtxo);

  const adapter = minswapV2AdapterDeployment(params.deployment.policyId, params.deployment.name, 0);
  const adapterUtxos = await params.client.getAddressUtxos(adapter.address);

  let oracleObservation: FeedObservation | null = null;
  let oracleError: string | undefined;
  try {
    const oracleUtxos = await params.client.getAddressUtxos(params.oracleAddress);
    const found = discoverOracleObservation(
      oracleUtxos,
      vault.policy,
      params.oracleFormat ?? "Charli3FeedV1",
    );
    if (found) {
      oracleObservation = found.observation;
    } else {
      oracleError = `No valid ${params.oracleFormat ?? "Charli3FeedV1"} oracle UTxO found at ${params.oracleAddress}`;
    }
  } catch (err) {
    oracleError = err instanceof Error ? err.message : String(err);
  }

  let proposal: RebalanceProposal | null = null;
  if (vault.status.kind === "Idle" && oracleObservation) {
    if (params.quantApiUrl) {
      proposal = await fetchQuantProposal(
        params.quantApiUrl,
        {
          vaultOutRef: `${vaultUtxo.input.txHash}#${vaultUtxo.input.outputIndex}`,
          balances: vault.balances,
          oracleObservation,
          nowMs,
        },
        params.fetchImpl,
      );
    } else if (params.localProposal) {
      proposal = params.localProposal(vault, oracleObservation, nowMs);
    }
  }

  const decision = evaluateKeeperDecision({
    vault,
    adapterUtxos,
    oracleObservation,
    oracleError,
    proposal,
    settings: params.settings,
    nowMs,
  });

  return {
    network: "preprod",
    networkMagic: 1,
    dryRun: params.dryRun ?? true,
    tip,
    vaultOutRef: `${vaultUtxo.input.txHash}#${vaultUtxo.input.outputIndex}`,
    vaultStatus: vault.status.kind,
    oracleObservedAtMs: oracleObservation ? oracleObservation.observedAtMs.toString() : null,
    adapterUtxoCount: adapterUtxos.length,
    decision,
  };
}
