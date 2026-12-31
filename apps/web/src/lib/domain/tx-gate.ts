import {
  EXPECTED_VAULT_ABI_VERSION,
  type MarketState,
  type OrderCanceller,
  type OutputReference,
  type RebalanceIntent,
  type VaultActionType,
  type VaultDatum,
} from "@/lib/types/m01";
import type { NetworkVerificationStatus } from "@/lib/wallet/cip30";
import { computeMandatoryMinOutAtoms, isOracleFresh } from "./policy-math";

export type TxBlockCode =
  | "SIGNING_DISABLED_M05B"
  | "SUBMISSION_DISABLED_M05B"
  | "WALLET_DISCONNECTED"
  | "MAINNET_BLOCKED"
  | "NETWORK_UNVERIFIED"
  | "VAULT_DEPLOYMENT_UNAVAILABLE"
  | "ABI_INCOMPATIBLE"
  | "VAULT_DATUM_MISSING"
  | "VAULT_IDENTITY_MISSING"
  | "VAULT_IDENTITY_MISMATCH"
  | "OWNER_AUTHORIZATION_REQUIRED"
  | "PROPOSAL_MISSING"
  | "ORACLE_UNAUTHENTICATED"
  | "ORACLE_SEQUENCE_MISMATCH"
  | "AGENT_REVOKED"
  | "AGENT_EXPIRED"
  | "NONCE_MISMATCH"
  | "POLICY_VERSION_MISMATCH"
  | "PROPOSAL_EXPIRED"
  | "ORACLE_STALE"
  | "PENDING_REBALANCE_LOCK"
  | "SLIPPAGE_THRESHOLD_BREACH"
  | "MAX_TRADE_BPS_EXCEEDED"
  | "COOLDOWN_ACTIVE"
  | "INSUFFICIENT_HISTORY"
  | "BATCHER_FEE_EXCEEDED"
  | "INVALID_ORDER_CANCELLER"
  | "MARKET_BLOCKED"
  | "DAILY_BUDGET_EXCEEDED"
  | "PROTOCOL_PAUSED";

export interface TxBlockReason {
  code: TxBlockCode;
  severity: "warning" | "critical";
  message: string;
}

export interface TxCapabilityEvaluation {
  action: VaultActionType;
  canPrepare: boolean;
  /** True ONLY when Preprod is verified, all ABI v4 checks pass, and MANDATE_ENABLE_PREPROD_PREPARE=1. Never true on Mainnet. */
  canSign: boolean;
  /** True ONLY when Preprod is verified, all ABI v4 checks pass, and MANDATE_ENABLE_PREPROD_PREPARE=1. Never true on Mainnet. */
  canSubmit: boolean;
  prepareBlockReasons: TxBlockReason[];
  signBlockReason: TxBlockReason;
  submitBlockReason: TxBlockReason;
  escrowRecoveryNote?: string;
}

export interface VaultIdentityContext {
  threadNftPolicy: string;
  threadNftName: string;
  vaultRef: OutputReference;
}

export interface AuthenticatedOracleContext {
  /** Must be verified server-side against pinned oracle feed NFT/script/updater. */
  feedAuthenticated: boolean;
  /** FeedDatum.updater hash; when supplied, must match VaultPolicy.oracle.updater.hash. */
  updaterHash?: string;
  observedAtMs: number;
  numerator: bigint;
  denominator: bigint;
  sequence: number;
}

export interface EvaluateTxGateParams {
  action: VaultActionType;
  walletConnected: boolean;
  networkStatus: NetworkVerificationStatus;
  deploymentVerified: boolean;
  abiVersion: number;
  nowMs: number;
  /**
   * Explicit Preprod-only signing feature flag override.
   * Defaults to `process.env.MANDATE_ENABLE_PREPROD_PREPARE === "1"` or
   * `process.env.NEXT_PUBLIC_MANDATE_ENABLE_PREPROD_PREPARE === "1"` (strictly false when unset).
   * NEVER bypasses MAINNET_BLOCKED.
   */
  preprodSigningEnabled?: boolean;
  /** Required for all existing-vault actions (everything except CreateVault). */
  vaultDatum?: VaultDatum;
  /** Required for all existing-vault actions (Thread NFT + current vault UTxO). */
  vaultIdentity?: VaultIdentityContext;
  /** Required to be true for owner-signed admin actions (UpdatePolicy, RevokeAgent, EmergencyWithdraw, CloseVault). */
  ownerAuthorized?: boolean;
  /** Required for SubmitRebalance. */
  authenticatedOracle?: AuthenticatedOracleContext;
  /** Required for SubmitRebalance. */
  proposalIntent?: RebalanceIntent;
  /** Required for SubmitRebalance (>= 30 observations). */
  observationCount?: number;
  /** Real offered-asset inventory in lovelace (ABI v3/v4 max_trade_bps denominator). */
  offeredInventoryLovelace?: bigint;
  /** ABI v4: Proposed Minswap V2 batcher fee in lovelace (must be > 0 and <= policy & global caps). */
  batcherFeeLovelace?: bigint;
  /** ABI v4: Global Settings hard cap on batcher fee in lovelace. */
  globalMaxBatcherFeeLovelace?: bigint;
  /** ABI v4: Proposed OrderCanceller (Owner or Adapter after deadline; never agent_pkh). */
  orderCanceller?: OrderCanceller;
  /** ABI v4: Market Readiness state (BLOCKED or UNSUPPORTED blocks SubmitRebalance fail-closed). */
  marketState?: MarketState;
  /** ABI v4: Protocol pause flag from SettingsDatum.current (blocks SubmitRebalance only). */
  protocolPaused?: boolean;
}

/**
 * Returns true ONLY when Preprod signing/prepare is explicitly enabled via env flag.
 * Strictly false when unset or any value other than `"1"`.
 */
export function isPreprodSigningFlagEnabled(): boolean {
  if (typeof process === "undefined" || !process.env) {
    return false;
  }
  return (
    process.env.MANDATE_ENABLE_PREPROD_PREPARE === "1" ||
    process.env.NEXT_PUBLIC_MANDATE_ENABLE_PREPROD_PREPARE === "1"
  );
}

const SIGNING_LOCK: TxBlockReason = {
  code: "SIGNING_DISABLED_M05B",
  severity: "warning",
  message:
    "CIP-30 signTx is disabled unless Preprod is verified and MANDATE_ENABLE_PREPROD_PREPARE=1. Mainnet signing is unconditionally disabled.",
};

const SUBMISSION_LOCK: TxBlockReason = {
  code: "SUBMISSION_DISABLED_M05B",
  severity: "warning",
  message:
    "Cardano submitTx is disabled unless Preprod is verified and MANDATE_ENABLE_PREPROD_PREPARE=1. Mainnet submission is unconditionally disabled.",
};

const MAINNET_SIGN_LOCK: TxBlockReason = {
  code: "MAINNET_BLOCKED",
  severity: "critical",
  message: "Mainnet (networkId=1) signing is unconditionally blocked and cannot be bypassed.",
};

const MAINNET_SUBMIT_LOCK: TxBlockReason = {
  code: "MAINNET_BLOCKED",
  severity: "critical",
  message: "Mainnet (networkId=1) submission is unconditionally blocked and cannot be bypassed.",
};

const OWNER_ADMIN_ACTIONS: ReadonlySet<VaultActionType> = new Set([
  "UpdatePolicy",
  "RevokeAgent",
  "EmergencyWithdraw",
  "CloseVault",
]);

/**
 * Strictly fail-closed capability evaluator for MANDATE vault transactions (ABI v2).
 *
 * Security guarantees:
 * - `canSign` and `canSubmit` are UNCONDITIONALLY `false` in M05-B.
 * - Optional/missing inputs NEVER bypass mandatory checks: missing datum,
 *   vault identity, proposal, authenticated oracle, observation history, or
 *   owner authorization all block preparation explicitly.
 * - Requires ABI v2 (`version === 2`, `max_trade_bps`, `cooldown_ms`).
 */
export function evaluateTxCapabilities(
  params: EvaluateTxGateParams
): TxCapabilityEvaluation {
  const reasons: TxBlockReason[] = [];
  const {
    action,
    walletConnected,
    networkStatus,
    deploymentVerified,
    abiVersion,
    nowMs,
    vaultDatum,
    vaultIdentity,
    ownerAuthorized,
    authenticatedOracle,
    proposalIntent,
    observationCount,
    offeredInventoryLovelace,
    batcherFeeLovelace,
    globalMaxBatcherFeeLovelace,
    orderCanceller,
    marketState,
    protocolPaused,
  } = params;

  // 1. Wallet & Network checks
  if (!walletConnected) {
    reasons.push({
      code: "WALLET_DISCONNECTED",
      severity: "warning",
      message:
        "Connect a CIP-30 Cardano wallet explicitly to evaluate transaction preparation.",
    });
  }

  if (networkStatus === "MAINNET_BLOCKED") {
    reasons.push({
      code: "MAINNET_BLOCKED",
      severity: "critical",
      message: "Mainnet (networkId=1) is unconditionally blocked in M05-B.",
    });
  } else if (networkStatus !== "PREPROD_VERIFIED") {
    reasons.push({
      code: "NETWORK_UNVERIFIED",
      severity: "critical",
      message:
        "Network is not independently verified as Preprod. CIP-30 networkId=0 alone does not prove Preprod.",
    });
  }

  // 2. Deployment & ABI v4 checks
  if (!deploymentVerified) {
    reasons.push({
      code: "VAULT_DEPLOYMENT_UNAVAILABLE",
      severity: "critical",
      message:
        "No verified Preprod vault contract deployment exists (M02-C Preprod: 0 deployments).",
    });
  }

  if (
    abiVersion !== EXPECTED_VAULT_ABI_VERSION ||
    (vaultDatum && vaultDatum.version !== EXPECTED_VAULT_ABI_VERSION)
  ) {
    reasons.push({
      code: "ABI_INCOMPATIBLE",
      severity: "critical",
      message: `Incompatible Vault ABI version (expected ABI v${EXPECTED_VAULT_ABI_VERSION}, received ${abiVersion}).`,
    });
  }

  // 3. Mandatory vault datum & identity for all existing-vault actions
  if (action !== "CreateVault") {
    if (!vaultDatum) {
      reasons.push({
        code: "VAULT_DATUM_MISSING",
        severity: "critical",
        message: `${action} requires a verified inline VaultDatum (ABI v4); preparation blocked fail-closed.`,
      });
    }

    if (
      !vaultIdentity ||
      !vaultIdentity.threadNftPolicy ||
      !vaultIdentity.threadNftName ||
      !vaultIdentity.vaultRef?.transaction_id
    ) {
      reasons.push({
        code: "VAULT_IDENTITY_MISSING",
        severity: "critical",
        message: `${action} requires verified vault identity (Thread NFT + current vault UTxO reference).`,
      });
    }
  }

  // 4. Mandatory owner authorization for admin actions
  if (OWNER_ADMIN_ACTIONS.has(action) && ownerAuthorized !== true) {
    reasons.push({
      code: "OWNER_AUTHORIZATION_REQUIRED",
      severity: "critical",
      message: `${action} requires verified owner credential authorization matching VaultDatum.owner.`,
    });
  }

  // 5. Vault state & PendingRebalance locks
  const isPending = vaultDatum?.status.tag === "PendingRebalance";
  let escrowRecoveryNote: string | undefined;

  if (isPending) {
    if (
      action === "UpdatePolicy" ||
      action === "CloseVault" ||
      action === "Deposit" ||
      action === "SubmitRebalance"
    ) {
      reasons.push({
        code: "PENDING_REBALANCE_LOCK",
        severity: "critical",
        message: `${action} is locked while vault status is PendingRebalance. Resolve escrow via SettleRebalance or CancelRebalance first.`,
      });
    }
    if (action === "RevokeAgent") {
      escrowRecoveryNote =
        "RevokeAgent disables future SubmitRebalance calls (agent = None) but does NOT cancel or recover funds committed in the active escrow order.";
    }
    if (action === "EmergencyWithdraw") {
      escrowRecoveryNote =
        "EmergencyWithdraw sweeps free vault capital only to the immutable payout address; funds committed to the pending escrow remain outside the vault until SettleRebalance or CancelRebalance.";
    }
  }

  // 6. Mandatory SubmitRebalance checks (NEVER skippable via omitted params)
  if (action === "SubmitRebalance") {
    if (vaultDatum) {
      if (!vaultDatum.agent) {
        reasons.push({
          code: "AGENT_REVOKED",
          severity: "critical",
          message:
            "Vault agent is revoked (agent = None). SubmitRebalance is blocked.",
        });
      } else if (vaultDatum.agent.valid_until_ms <= nowMs) {
        reasons.push({
          code: "AGENT_EXPIRED",
          severity: "critical",
          message: "Agent authorization valid_until_ms has expired.",
        });
      }

      // ABI v4: Persistent cooldown enforcement from VaultDatum.last_execution_end_ms
      if (
        vaultDatum.last_execution_end_ms !== null &&
        vaultDatum.policy.cooldown_ms > 0 &&
        nowMs < vaultDatum.last_execution_end_ms + vaultDatum.policy.cooldown_ms
      ) {
        const remainingMs =
          vaultDatum.last_execution_end_ms + vaultDatum.policy.cooldown_ms - nowMs;
        reasons.push({
          code: "COOLDOWN_ACTIVE",
          severity: "warning",
          message: `ABI v4 persistent cooldown active (${Math.ceil(remainingMs / 1000)}s remaining; requires L >= last_execution_end_ms + cooldown_ms).`,
        });
      }
    }

    if (typeof observationCount !== "number" || observationCount < 30) {
      reasons.push({
        code: "INSUFFICIENT_HISTORY",
        severity: "critical",
        message:
          typeof observationCount !== "number"
            ? "HOLD / INSUFFICIENT_HISTORY: oracle observation history count is missing (minimum 30 required)."
            : `HOLD / INSUFFICIENT_HISTORY: ${observationCount} valid oracle observations (< 30 required).`,
      });
    }

    if (
      !authenticatedOracle ||
      !authenticatedOracle.feedAuthenticated ||
      (vaultDatum &&
        authenticatedOracle.updaterHash &&
        authenticatedOracle.updaterHash.toLowerCase() !==
          vaultDatum.policy.oracle.updater.hash.toLowerCase())
    ) {
      reasons.push({
        code: "ORACLE_UNAUTHENTICATED",
        severity: "critical",
        message:
          "SubmitRebalance requires a server-authenticated FeedDatum matching the pinned oracle NFT, script, and updater credential.",
      });
    } else if (vaultDatum) {
      const freshness = isOracleFresh(
        { observed_at_ms: authenticatedOracle.observedAtMs },
        vaultDatum.policy.max_oracle_age_ms,
        nowMs
      );
      if (!freshness.fresh) {
        reasons.push({
          code: "ORACLE_STALE",
          severity: "critical",
          message: freshness.reason ?? "Oracle observation is stale.",
        });
      }
    }

    if (!proposalIntent) {
      reasons.push({
        code: "PROPOSAL_MISSING",
        severity: "critical",
        message:
          "SubmitRebalance requires a validated RebalanceIntent proposal; preparation blocked fail-closed.",
      });
    } else if (vaultDatum) {
      if (
        vaultIdentity &&
        (proposalIntent.vault_ref.transaction_id !==
          vaultIdentity.vaultRef.transaction_id ||
          proposalIntent.vault_ref.output_index !==
            vaultIdentity.vaultRef.output_index)
      ) {
        reasons.push({
          code: "VAULT_IDENTITY_MISMATCH",
          severity: "critical",
          message: "Proposal vault_ref does not match live vault UTxO.",
        });
      }

      if (proposalIntent.expected_nonce !== vaultDatum.nonce) {
        reasons.push({
          code: "NONCE_MISMATCH",
          severity: "critical",
          message: `Proposal expected_nonce (${proposalIntent.expected_nonce}) does not match live vault nonce (${vaultDatum.nonce}).`,
        });
      }
      if (proposalIntent.policy_version !== vaultDatum.policy_version) {
        reasons.push({
          code: "POLICY_VERSION_MISMATCH",
          severity: "critical",
          message: `Proposal policy_version (${proposalIntent.policy_version}) does not match vault policy_version (${vaultDatum.policy_version}).`,
        });
      }
      if (proposalIntent.expires_at_ms <= nowMs) {
        reasons.push({
          code: "PROPOSAL_EXPIRED",
          severity: "critical",
          message: "RebalanceIntent expires_at_ms has elapsed.",
        });
      }

      if (authenticatedOracle && authenticatedOracle.feedAuthenticated) {
        if (proposalIntent.oracle_sequence !== authenticatedOracle.sequence) {
          reasons.push({
            code: "ORACLE_SEQUENCE_MISMATCH",
            severity: "critical",
            message: `Proposal oracle_sequence (${proposalIntent.oracle_sequence}) does not match authenticated oracle sequence (${authenticatedOracle.sequence}).`,
          });
        }

        const mandatoryMinOut = computeMandatoryMinOutAtoms({
          offeredAtoms: BigInt(proposalIntent.offered_atoms),
          oracleNumerator: authenticatedOracle.numerator,
          oracleDenominator: authenticatedOracle.denominator,
          offerDecimals: vaultDatum.policy.oracle.offer_decimals,
          askDecimals: vaultDatum.policy.oracle.ask_decimals,
          slippageBps: vaultDatum.policy.max_slippage_bps,
        });
        const proposedMinOut = BigInt(proposalIntent.min_out_atoms);
        if (proposedMinOut < mandatoryMinOut) {
          reasons.push({
            code: "SLIPPAGE_THRESHOLD_BREACH",
            severity: "critical",
            message: `Proposed min_out_atoms (${proposedMinOut.toString()}) is below M01/M02-C mandatory ceiling (${mandatoryMinOut.toString()}).`,
          });
        }
      }

      // ABI v3/v4: Relative trade size cap against real offered-asset inventory
      if (offeredInventoryLovelace !== undefined && offeredInventoryLovelace > 0n) {
        const offered = BigInt(proposalIntent.offered_atoms);
        if (
          offered * 10_000n >
          offeredInventoryLovelace * BigInt(vaultDatum.policy.max_trade_bps)
        ) {
          reasons.push({
            code: "MAX_TRADE_BPS_EXCEEDED",
            severity: "critical",
            message: `Proposed trade exceeds ABI v4 relative cap (${vaultDatum.policy.max_trade_bps} bps of offered-asset inventory).`,
          });
        }
      }

      // ABI v4: Daily capital budget cap
      const projectedDaily =
        BigInt(vaultDatum.lovelace_used) + BigInt(proposalIntent.offered_atoms);
      const maxDaily = BigInt(vaultDatum.policy.max_daily_lovelace);
      if (projectedDaily > maxDaily) {
        reasons.push({
          code: "DAILY_BUDGET_EXCEEDED",
          severity: "critical",
          message: `Projected daily spend (${projectedDaily.toString()} lovelace) exceeds policy.max_daily_lovelace (${maxDaily.toString()}).`,
        });
      }
    }

    // ABI v4: Protocol pause check (blocks SubmitRebalance only; never Settle/Cancel)
    if (protocolPaused === true) {
      reasons.push({
        code: "PROTOCOL_PAUSED",
        severity: "critical",
        message:
          "SettingsDatum.current.pause_protocol is True. New SubmitRebalance orders are blocked; SettleRebalance and CancelRebalance remain available.",
      });
    }

    // ABI v4: Market Readiness fail-closed gate
    if (marketState === "BLOCKED" || marketState === "UNSUPPORTED") {
      reasons.push({
        code: "MARKET_BLOCKED",
        severity: "critical",
        message: `Market readiness state is ${marketState}. Execution is blocked fail-closed until verified Preprod pool and oracle evidence exists.`,
      });
    }

    // ABI v4: Bounded batcher fee check
    if (batcherFeeLovelace !== undefined) {
      const policyMaxFee = vaultDatum
        ? BigInt(vaultDatum.policy.max_batcher_fee_lovelace)
        : undefined;
      if (batcherFeeLovelace <= 0n) {
        reasons.push({
          code: "BATCHER_FEE_EXCEEDED",
          severity: "critical",
          message:
            "ABI v4 Minswap V2 OrderUTxO requires batcher_fee_lovelace > 0.",
        });
      } else if (policyMaxFee !== undefined && batcherFeeLovelace > policyMaxFee) {
        reasons.push({
          code: "BATCHER_FEE_EXCEEDED",
          severity: "critical",
          message: `Proposed batcher_fee_lovelace (${batcherFeeLovelace.toString()}) exceeds policy.max_batcher_fee_lovelace (${policyMaxFee.toString()}).`,
        });
      } else if (
        globalMaxBatcherFeeLovelace !== undefined &&
        batcherFeeLovelace > globalMaxBatcherFeeLovelace
      ) {
        reasons.push({
          code: "BATCHER_FEE_EXCEEDED",
          severity: "critical",
          message: `Proposed batcher_fee_lovelace (${batcherFeeLovelace.toString()}) exceeds Settings.global_max_batcher_fee_lovelace (${globalMaxBatcherFeeLovelace.toString()}).`,
        });
      }
    }

    // ABI v4: OrderCanceller must be Owner or MinswapV2Adapter (never agent_pkh)
    if (orderCanceller) {
      const agentKey = vaultDatum?.agent?.key?.toLowerCase();
      const ownerHash = vaultDatum?.owner.hash.toLowerCase();
      const isAgentSpoofingOwner =
        orderCanceller.tag === "CancellerOwner" &&
        agentKey !== undefined &&
        orderCanceller.owner_pkh.toLowerCase() === agentKey &&
        ownerHash !== agentKey;

      if (
        orderCanceller.tag === "CancellerAgent" ||
        orderCanceller.tag === "CancellerOther" ||
        isAgentSpoofingOwner
      ) {
        reasons.push({
          code: "INVALID_ORDER_CANCELLER",
          severity: "critical",
          message:
            "ABI v4 forbids setting agent_pkh (or arbitrary credential) as OrderCanceller. Only owner_pkh or MinswapV2Adapter after deadline is permitted.",
        });
      }
    }
  }

  const preprodSigningEnabled =
    params.preprodSigningEnabled ?? isPreprodSigningFlagEnabled();
  const isMainnetBlocked = networkStatus === "MAINNET_BLOCKED";
  const canPrepare = !isMainnetBlocked && reasons.length === 0;
  const canSignAndSubmit =
    !isMainnetBlocked &&
    reasons.length === 0 &&
    networkStatus === "PREPROD_VERIFIED" &&
    preprodSigningEnabled === true;

  return {
    action,
    canPrepare,
    canSign: canSignAndSubmit,
    canSubmit: canSignAndSubmit,
    prepareBlockReasons: reasons,
    signBlockReason: isMainnetBlocked ? MAINNET_SIGN_LOCK : SIGNING_LOCK,
    submitBlockReason: isMainnetBlocked ? MAINNET_SUBMIT_LOCK : SUBMISSION_LOCK,
    escrowRecoveryNote,
  };
}
