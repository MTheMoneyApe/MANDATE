import {
  EXPECTED_VAULT_ABI_VERSION,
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
  abiVersion: 2;
  vaultScriptAddress: string;
  threadNftPolicyId: string;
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
  | "LOVELACE_AMOUNT_INVALID";

export interface VaultValidationResult {
  valid: boolean;
  errors: { code: VaultValidationErrorCode; message: string }[];
  datum?: VaultDatum;
  threadNftUnit?: string;
}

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

/**
 * Validates a discovered on-chain vault UTxO against PR #6 ABI v2.
 * Fail-closed: rejects ABI v1 datums, missing Thread NFTs, missing ABI v2
 * policy fields (`max_trade_bps`, `cooldown_ms`), or malformed fields.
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

  // 1. Validate Thread NFT presence and exact quantity = 1
  const threadAssets = utxo.assets.filter((a) =>
    a.unit.startsWith(manifest.threadNftPolicyId)
  );
  if (threadAssets.length !== 1) {
    errors.push({
      code: "THREAD_NFT_MISSING",
      message: `Expected exactly 1 Thread NFT under policy ${manifest.threadNftPolicyId}, found ${threadAssets.length}.`,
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

  // 2. Validate inline datum schema & ABI v2 version === 2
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
      message: `Incompatible VaultDatum.version: expected ${EXPECTED_VAULT_ABI_VERSION} (ABI v2), got ${String(d.version)}.`,
    });
  }

  // 3. Validate ABI v2 policy fields (max_trade_bps in 1..10_000, cooldown_ms >= 0)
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
        message: "ABI v2 requires VaultPolicy.max_trade_bps in [1, 10000].",
      });
    }
    if (!isNonNegativeInt(policy.cooldown_ms)) {
      errors.push({
        code: "ABI_INCOMPATIBLE",
        message: "ABI v2 requires non-negative integer VaultPolicy.cooldown_ms.",
      });
    }
  }

  // 4. Owner credential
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

  // 5. Nonce & policy_version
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

  // 6. Status & PendingOrder validation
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
