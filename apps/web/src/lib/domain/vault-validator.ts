import {
  EXPECTED_VAULT_ABI_VERSION,
  type FeedDatum,
  type OracleReference,
  type VaultDatum,
} from "@/lib/types/m01";

export interface RawDiscoveredVaultUtxo {
  txHash: string;
  outputIndex: number;
  address: string;
  assets: { unit: string; quantity: string }[];
  inlineDatum: unknown;
}

export interface VerifiedDeploymentManifest {
  network: "preprod";
  abiVersion: 4;
  vaultScriptAddress: string;
  threadNftPolicyId: string;
  threadNftName?: string;
  orderMarkerPolicyId?: string;
}

export type VaultValidationErrorCode =
  | "ABI_INCOMPATIBLE"
  | "THREAD_NFT_MISSING"
  | "THREAD_NFT_QUANTITY_INVALID"
  | "OWNER_INVALID"
  | "NONCE_INVALID"
  | "POLICY_VERSION_INVALID"
  | "POLICY_BOUNDS_INVALID"
  | "PENDING_ORDER_INVALID"
  | "LOVELACE_AMOUNT_INVALID"
  | "LAST_EXECUTION_INVALID";

export interface VaultValidationResult {
  valid: boolean;
  errors: { code: VaultValidationErrorCode; message: string }[];
  datum?: VaultDatum;
  threadNftUnit?: string;
}

const MAX_ORACLE_COMPONENT = 10n ** 18n;

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

function isPositiveBigIntString(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d+$/.test(v)) return false;
  return BigInt(v) > 0n;
}

function isNonNegativeBigIntString(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d+$/.test(v)) return false;
  return BigInt(v) >= 0n;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

/**
 * Validates an ABI v3 `FeedDatum` against the vault's pinned `OracleReference`.
 * Mirrors `on-chain/lib/vault/oracle.ak` from PR #8.
 */
export function validateFeedDatum(
  feed: FeedDatum,
  ref: OracleReference
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (feed.updater.toLowerCase() !== ref.updater.hash.toLowerCase()) {
    errors.push(
      `Oracle FeedDatum updater (${feed.updater}) does not match pinned oracle updater (${ref.updater.hash}).`
    );
  }

  const obs = feed.observation;
  if (obs.version !== 1) {
    errors.push(`Unsupported OracleDatum.version: expected 1, got ${String(obs.version)}.`);
  }

  if (
    obs.offer.policy !== ref.offer.policy ||
    obs.offer.name !== ref.offer.name ||
    obs.ask.policy !== ref.ask.policy ||
    obs.ask.name !== ref.ask.name
  ) {
    errors.push("Oracle observation directed pair (offer -> ask) does not match VaultPolicy.");
  }

  if (
    obs.offer_decimals !== ref.offer_decimals ||
    obs.ask_decimals !== ref.ask_decimals
  ) {
    errors.push("Oracle observation decimals do not match VaultPolicy.");
  }

  try {
    const num = BigInt(obs.numerator);
    const den = BigInt(obs.denominator);
    if (num <= 0n || den <= 0n) {
      errors.push("Oracle rational numerator and denominator must be strictly positive.");
    } else if (num > MAX_ORACLE_COMPONENT || den > MAX_ORACLE_COMPONENT) {
      errors.push("Oracle rational components exceed 10^18 bound.");
    } else if (gcdBigInt(num, den) !== 1n) {
      errors.push("Oracle rational fraction must be canonical/reduced (gcd === 1).");
    }
  } catch {
    errors.push("Oracle rational numerator/denominator must be valid BigInt strings.");
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates a discovered on-chain vault UTxO against PR #8 ABI v3.
 * Fail-closed: rejects ABI v1 and v2 datums, missing Thread NFTs, missing ABI v3
 * `last_execution_end_ms`, or malformed policy/order fields.
 */
export function validateDiscoveredVaultUtxo(
  utxo: RawDiscoveredVaultUtxo,
  manifest: VerifiedDeploymentManifest
): VaultValidationResult {
  const errors: { code: VaultValidationErrorCode; message: string }[] = [];

  if (manifest.abiVersion !== EXPECTED_VAULT_ABI_VERSION) {
    errors.push({
      code: "ABI_INCOMPATIBLE",
      message: `Unsupported deployment ABI version: ${String(manifest.abiVersion)}. Expected ABI v${EXPECTED_VAULT_ABI_VERSION}.`,
    });
  }

  // 1. Thread NFT presence and exact quantity = 1
  const expectedUnit = manifest.threadNftName
    ? `${manifest.threadNftPolicyId}${manifest.threadNftName}`.toLowerCase()
    : null;
  const threadAssets = utxo.assets.filter((a) => {
    const u = a.unit.toLowerCase();
    return expectedUnit
      ? u === expectedUnit
      : u.startsWith(manifest.threadNftPolicyId.toLowerCase());
  });
  if (threadAssets.length !== 1) {
    errors.push({
      code: "THREAD_NFT_MISSING",
      message: expectedUnit
        ? `Expected exactly 1 Thread NFT (${expectedUnit}), found ${threadAssets.length}.`
        : `Expected exactly 1 Thread NFT under policy ${manifest.threadNftPolicyId}, found ${threadAssets.length}.`,
    });
  } else {
    const qty = BigInt(threadAssets[0].quantity);
    if (qty !== 1n) {
      errors.push({
        code: "THREAD_NFT_QUANTITY_INVALID",
        message: `Thread NFT quantity must be 1, found ${qty.toString()}.`,
      });
    }
  }

  // 2. Inline datum schema & ABI v4 version === 4
  if (!utxo.inlineDatum || typeof utxo.inlineDatum !== "object") {
    errors.push({
      code: "ABI_INCOMPATIBLE",
      message: "Vault UTxO is missing an inline VaultDatum.",
    });
    return { valid: false, errors };
  }

  const d = utxo.inlineDatum as Record<string, unknown>;
  if (d.version !== EXPECTED_VAULT_ABI_VERSION) {
    errors.push({
      code: "ABI_INCOMPATIBLE",
      message: `Incompatible VaultDatum.version: expected ${EXPECTED_VAULT_ABI_VERSION} (ABI v4), got ${String(d.version)}.`,
    });
  }

  // 3. Policy bounds (max_trade_bps in 1..10_000, cooldown_ms >= 0)
  const policy = d.policy as Record<string, unknown> | undefined;
  if (!policy || typeof policy !== "object") {
    errors.push({
      code: "POLICY_BOUNDS_INVALID",
      message: "VaultDatum.policy is missing.",
    });
  } else {
    if (
      typeof policy.max_trade_bps !== "number" ||
      !Number.isInteger(policy.max_trade_bps) ||
      policy.max_trade_bps < 1 ||
      policy.max_trade_bps > 10_000
    ) {
      errors.push({
        code: "ABI_INCOMPATIBLE",
        message: "ABI v4 requires VaultPolicy.max_trade_bps in [1, 10000].",
      });
    }
    if (!isNonNegativeInt(policy.cooldown_ms)) {
      errors.push({
        code: "ABI_INCOMPATIBLE",
        message: "ABI v4 requires non-negative integer VaultPolicy.cooldown_ms.",
      });
    }
  }

  // 4. ABI v4 persistent last_execution_end_ms: Option<Int> (null or non-negative integer)
  if (
    !("last_execution_end_ms" in d) ||
    (d.last_execution_end_ms !== null &&
      !isNonNegativeInt(d.last_execution_end_ms))
  ) {
    errors.push({
      code: "LAST_EXECUTION_INVALID",
      message:
        "ABI v4 requires VaultDatum.last_execution_end_ms to be null or a non-negative POSIX ms integer.",
    });
  }

  // 5. Owner credential
  const owner = d.owner as Record<string, unknown> | undefined;
  if (
    !owner ||
    (owner.type !== "VerificationKey" && owner.type !== "Script") ||
    typeof owner.hash !== "string" ||
    owner.hash.length < 32
  ) {
    errors.push({
      code: "OWNER_INVALID",
      message: "VaultDatum.owner is missing or malformed.",
    });
  }

  // 6. Nonce & policy_version & lovelace_used
  if (!isNonNegativeInt(d.nonce)) {
    errors.push({
      code: "NONCE_INVALID",
      message: "VaultDatum.nonce must be a non-negative integer.",
    });
  }
  if (!isNonNegativeInt(d.policy_version)) {
    errors.push({
      code: "POLICY_VERSION_INVALID",
      message: "VaultDatum.policy_version must be a non-negative integer.",
    });
  }
  if (!isNonNegativeBigIntString(d.lovelace_used)) {
    errors.push({
      code: "LOVELACE_AMOUNT_INVALID",
      message: "VaultDatum.lovelace_used must be a non-negative BigInt decimal string.",
    });
  }

  // 7. Status & PendingOrder validation
  const status = d.status as Record<string, unknown> | undefined;
  if (!status || (status.tag !== "Idle" && status.tag !== "PendingRebalance")) {
    errors.push({
      code: "ABI_INCOMPATIBLE",
      message: "VaultDatum.status must be Idle or PendingRebalance.",
    });
  } else if (status.tag === "PendingRebalance") {
    const order = status.order as Record<string, unknown> | undefined;
    if (
      !order ||
      typeof order.marker_name !== "string" ||
      order.marker_name.length === 0 ||
      !isPositiveBigIntString(order.offered_atoms) ||
      !isPositiveBigIntString(order.min_out_atoms) ||
      !isNonNegativeInt(order.submitted_nonce)
    ) {
      errors.push({
        code: "PENDING_ORDER_INVALID",
        message: "PendingRebalance order fields are missing or malformed.",
      });
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    datum: utxo.inlineDatum as VaultDatum,
    threadNftUnit: threadAssets[0]?.unit,
  };
}
