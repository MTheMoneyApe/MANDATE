import type { RebalanceIntent, VaultActionType, VaultDatum } from "@/lib/types/m01";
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
  | "AGENT_REVOKED"
  | "AGENT_EXPIRED"
  | "NONCE_MISMATCH"
  | "POLICY_VERSION_MISMATCH"
  | "PROPOSAL_EXPIRED"
  | "ORACLE_STALE"
  | "PENDING_REBALANCE_LOCK"
  | "SLIPPAGE_THRESHOLD_BREACH"
  | "INSUFFICIENT_HISTORY";

export interface TxBlockReason {
  code: TxBlockCode;
  severity: "warning" | "critical";
  message: string;
}

export interface TxCapabilityEvaluation {
  action: VaultActionType;
  canPrepare: boolean;
  /** Unconditionally false in M05 Checkpoint B. */
  canSign: false;
  /** Unconditionally false in M05 Checkpoint B. */
  canSubmit: false;
  prepareBlockReasons: TxBlockReason[];
  signBlockReason: TxBlockReason;
  submitBlockReason: TxBlockReason;
  escrowRecoveryNote?: string;
}

export interface EvaluateTxGateParams {
  action: VaultActionType;
  walletConnected: boolean;
  networkStatus: NetworkVerificationStatus;
  deploymentVerified: boolean;
  abiVersion: number;
  nowMs: number;
  vaultDatum?: VaultDatum;
  oracleObservedAtMs?: number;
  oracleNumerator?: bigint;
  oracleDenominator?: bigint;
  proposalIntent?: RebalanceIntent;
  observationCount?: number;
}

const SIGNING_LOCK: TxBlockReason = {
  code: "SIGNING_DISABLED_M05B",
  severity: "warning",
  message:
    "CIP-30 signTx is unconditionally disabled in M05 Checkpoint B. No signatures can be requested.",
};

const SUBMISSION_LOCK: TxBlockReason = {
  code: "SUBMISSION_DISABLED_M05B",
  severity: "warning",
  message:
    "Cardano submitTx is unconditionally disabled in M05 Checkpoint B. No transactions can be broadcast.",
};

/**
 * Fail-closed capability evaluator for MANDATE vault transactions.
 *
 * Guarantees:
 * - `canSign` and `canSubmit` are ALWAYS `false` in M05-B.
 * - `canPrepare` fails closed on any network, deployment, ABI, nonce,
 *   policy_version, expiry, oracle freshness, PendingRebalance, or slippage violation.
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
    oracleObservedAtMs,
    oracleNumerator,
    oracleDenominator,
    proposalIntent,
    observationCount,
  } = params;

  // 1. Wallet & Network checks
  if (!walletConnected) {
    reasons.push({
      code: "WALLET_DISCONNECTED",
      severity: "warning",
      message: "Connect a CIP-30 Cardano wallet explicitly to evaluate transaction preparation.",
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

  // 2. Deployment & ABI checks
  if (!deploymentVerified) {
    reasons.push({
      code: "VAULT_DEPLOYMENT_UNAVAILABLE",
      severity: "critical",
      message:
        "No verified Preprod vault contract deployment exists (M02-A Preprod is NO-GO).",
    });
  }

  if (abiVersion !== 1 || (vaultDatum && vaultDatum.version !== 1)) {
    reasons.push({
      code: "ABI_INCOMPATIBLE",
      severity: "critical",
      message: `Incompatible Vault ABI version (expected 1, received ${abiVersion}).`,
    });
  }

  // 3. Vault state & PendingRebalance locks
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

  // 4. SubmitRebalance-specific M01 checks
  if (action === "SubmitRebalance" && vaultDatum) {
    if (!vaultDatum.agent) {
      reasons.push({
        code: "AGENT_REVOKED",
        severity: "critical",
        message: "Vault agent is revoked (agent = None). SubmitRebalance is blocked.",
      });
    } else if (vaultDatum.agent.valid_until_ms <= nowMs) {
      reasons.push({
        code: "AGENT_EXPIRED",
        severity: "critical",
        message: "Agent authorization valid_until_ms has expired.",
      });
    }

    if (
      typeof observationCount === "number" &&
      observationCount < 30
    ) {
      reasons.push({
        code: "INSUFFICIENT_HISTORY",
        severity: "warning",
        message: `HOLD / INSUFFICIENT_HISTORY: ${observationCount} valid oracle observations (< 30 required).`,
      });
    }

    if (typeof oracleObservedAtMs === "number") {
      const freshness = isOracleFresh(
        { observed_at_ms: oracleObservedAtMs },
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

    if (proposalIntent) {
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

      if (oracleNumerator && oracleDenominator) {
        const mandatoryMinOut = computeMandatoryMinOutAtoms({
          offeredAtoms: BigInt(proposalIntent.offered_atoms),
          oracleNumerator,
          oracleDenominator,
          offerDecimals: vaultDatum.policy.oracle.offer_decimals,
          askDecimals: vaultDatum.policy.oracle.ask_decimals,
          slippageBps: vaultDatum.policy.max_slippage_bps,
        });
        const proposedMinOut = BigInt(proposalIntent.min_out_atoms);
        if (proposedMinOut < mandatoryMinOut) {
          reasons.push({
            code: "SLIPPAGE_THRESHOLD_BREACH",
            severity: "critical",
            message: `Proposed min_out_atoms (${proposedMinOut.toString()}) is below M01 mandatory ceiling (${mandatoryMinOut.toString()}).`,
          });
        }
      }
    }
  }

  return {
    action,
    canPrepare: reasons.length === 0,
    canSign: false,
    canSubmit: false,
    prepareBlockReasons: reasons,
    signBlockReason: SIGNING_LOCK,
    submitBlockReason: SUBMISSION_LOCK,
    escrowRecoveryNote,
  };
}
