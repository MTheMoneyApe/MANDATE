import type {
  ActivityEvent,
  AssetMetadata,
  OracleObservationPoint,
  PortfolioHistoryPoint,
  StrategyProposal,
  VaultRecord,
} from "@/lib/types/ui";

/**
 * Fixed reference timestamp for deterministic SSR & test rendering of DEMO DATA.
 * 2026-12-10T18:00:00.000Z (UTC day index 20797).
 */
export const DEMO_REFERENCE_NOW_MS = 1_796_925_600_000;
const DEMO_UTC_DAY = Math.floor(DEMO_REFERENCE_NOW_MS / 86_400_000);

export const DEMO_ASSETS: Record<"ADA" | "USDM" | "SNEK" | "IAG", AssetMetadata> = {
  ADA: {
    id: { policy: "", name: "" },
    ticker: "ADA",
    name: "Cardano",
    decimals: 6,
    demoUsdPrice: 0.652,
  },
  USDM: {
    id: {
      policy: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad",
      name: "0014df105553444d",
    },
    ticker: "USDM",
    name: "Mehen USDM",
    decimals: 6,
    demoUsdPrice: 1.0,
  },
  SNEK: {
    id: {
      policy: "279c909f348e533da5808898f87f9a14bb2c3dfbbacccd631d927a3f",
      name: "534e454b",
    },
    ticker: "SNEK",
    name: "Snek",
    decimals: 0,
    demoUsdPrice: 0.0041,
  },
  IAG: {
    id: {
      policy: "5d16cc1a177b5d9ba9cfa9793b07e60f1fb70fea1f8aef064415d114",
      name: "494147",
    },
    ticker: "IAG",
    name: "Iagon",
    decimals: 6,
    demoUsdPrice: 0.145,
  },
};

export const DEMO_VAULTS: VaultRecord[] = [
  {
    id: "vault-ada-usdm-01",
    name: "Core Treasury · ADA / USDM",
    threadNftPolicy: "9a3f11c8b4e20d5f6a7c8b9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b",
    threadNftName: "5e4694bf041dae12c1ebf738490e7b7eeb1de44a17ac58ab6c4dc1c6af6e044d",
    vaultRef: {
      transaction_id: "demo_utxo_1189862b6cd9188225c34dd85db11e3670e73536ef856df8ea9237b50621",
      output_index: 0,
    },
    datum: {
      version: 4,
      owner: {
        type: "VerificationKey",
        hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c",
      },
      payout: "addr_test1qzm8d3k9w2p7x4n6r5t8v1y0z3c5m7j9k2l4p6q8r0s2t4u6v8w0x2y4z6",
      policy: {
        oracle: {
          policy: "f01e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabbcc",
          name: "4f5241434c455f4144415f5553444d",
          script: "887766554433221100ffeeddccbbaa99887766554433221100ffeedd",
          updater: {
            type: "VerificationKey",
            hash: "d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2",
          },
          offer: DEMO_ASSETS.ADA.id,
          ask: DEMO_ASSETS.USDM.id,
          offer_decimals: 6,
          ask_decimals: 6,
        },
        adapter_script: "445566778899aabbccddeeff00112233445566778899aabbccddeeff",
        order_marker_policy: "7766554433221100aabbccddeeff99887766554433221100aabbccdd",
        max_oracle_age_ms: 120_000,
        max_validity_ms: 180_000,
        max_order_lifetime_ms: 1_800_000,
        max_slippage_bps: 100, // 1.00%
        max_trades_per_day: 6,
        max_trade_lovelace: "15000000000", // 15,000 ADA
        max_daily_lovelace: "45000000000", // 45,000 ADA
        max_batcher_fee_lovelace: "2000000", // 2 ADA
        max_order_deposit_lovelace: "2000000", // 2 ADA
        min_vault_lovelace: "5000000", // 5 ADA
        max_trade_bps: 2500,
        cooldown_ms: 60_000,
      },
      policy_version: 3,
      agent: {
        type: "AgentKey",
        key: "5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f607",
        valid_until_ms: DEMO_REFERENCE_NOW_MS + 14 * 86_400_000,
      },
      nonce: 14,
      budget_day: DEMO_UTC_DAY,
      trades_used: 2,
      lovelace_used: "18500000000", // 18,500 ADA used of 45,000 ADA
      status: { tag: "Idle" },
      last_execution_end_ms: DEMO_REFERENCE_NOW_MS - 3 * 3_600_000,
    },
    oracleDatum: {
      version: 1,
      offer: DEMO_ASSETS.ADA.id,
      ask: DEMO_ASSETS.USDM.id,
      offer_decimals: 6,
      ask_decimals: 6,
      numerator: "163",
      denominator: "250", // 0.652 USDM per ADA (M01 spec example)
      observed_at_ms: DEMO_REFERENCE_NOW_MS - 24_000,
      sequence: 4182,
    },
    offerAsset: DEMO_ASSETS.ADA,
    askAsset: DEMO_ASSETS.USDM,
    holdings: [
      {
        asset: DEMO_ASSETS.ADA,
        vaultFreeAtoms: "112500000000", // 112,500 ADA
        escrowCommittedAtoms: "0",
        targetWeightPct: 60,
      },
      {
        asset: DEMO_ASSETS.USDM,
        vaultFreeAtoms: "48900000000", // 48,900 USDM
        escrowCommittedAtoms: "0",
        targetWeightPct: 40,
      },
    ],
    demoPortfolioValueUsd: 122_250.0,
    demoVaultFreeValueUsd: 122_250.0,
    demoEscrowCommittedValueUsd: 0,
    lastRebalanceAtMs: DEMO_REFERENCE_NOW_MS - 3 * 3_600_000,
    lastRebalanceSummary: "Sold 9,250.00 ADA -> received 6,012.40 USDM (net)",
    isDemoData: true,
  },
  {
    id: "vault-ada-iag-02",
    name: "Systematic Spot · ADA / IAG",
    threadNftPolicy: "1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e",
    threadNftName: "7c8122ab931fae12c1ebf738490e7b7eeb1de44a17ac58ab6c4dc1c6af9b1120",
    vaultRef: {
      transaction_id: "demo_utxo_2b7a25d84c5deb934f40008aca9a3d181025f70e308b5a203f4f0abd878a",
      output_index: 0,
    },
    datum: {
      version: 4,
      owner: {
        type: "VerificationKey",
        hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c",
      },
      payout: "addr_test1qzm8d3k9w2p7x4n6r5t8v1y0z3c5m7j9k2l4p6q8r0s2t4u6v8w0x2y4z6",
      policy: {
        oracle: {
          policy: "a11e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabb01",
          name: "4f5241434c455f4144415f494147",
          script: "887766554433221100ffeeddccbbaa99887766554433221100ffeedd",
          updater: {
            type: "VerificationKey",
            hash: "d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2",
          },
          offer: DEMO_ASSETS.ADA.id,
          ask: DEMO_ASSETS.IAG.id,
          offer_decimals: 6,
          ask_decimals: 6,
        },
        adapter_script: "445566778899aabbccddeeff00112233445566778899aabbccddeeff",
        order_marker_policy: "7766554433221100aabbccddeeff99887766554433221100aabbccdd",
        max_oracle_age_ms: 90_000,
        max_validity_ms: 180_000,
        max_order_lifetime_ms: 1_200_000,
        max_slippage_bps: 75, // 0.75%
        max_trades_per_day: 4,
        max_trade_lovelace: "10000000000", // 10,000 ADA
        max_daily_lovelace: "25000000000", // 25,000 ADA
        max_batcher_fee_lovelace: "2000000",
        max_order_deposit_lovelace: "2000000",
        min_vault_lovelace: "5000000",
        max_trade_bps: 2500,
        cooldown_ms: 60_000,
      },
      policy_version: 2,
      agent: {
        type: "AgentKey",
        key: "90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b",
        valid_until_ms: DEMO_REFERENCE_NOW_MS + 5 * 86_400_000,
      },
      nonce: 9,
      budget_day: DEMO_UTC_DAY,
      trades_used: 3,
      lovelace_used: "22000000000", // 22,000 / 25,000 ADA
      status: {
        tag: "PendingRebalance",
        order: {
          marker_name: "3f2a99c0e1d4b5a69788796a5b4c3d2e1f00112233445566778899aa",
          submitted_nonce: 8,
          offered_atoms: "8000000000", // 8,000 ADA committed to escrow
          min_out_atoms: "35699310345", // 35,699.31 IAG min net out
          oracle_sequence: 1940,
          expires_at_ms: DEMO_REFERENCE_NOW_MS + 780_000, // 13m remaining
          batcher_fee_lovelace: "2000000",
          order_deposit_lovelace: "2000000",
        },
      },
      last_execution_end_ms: DEMO_REFERENCE_NOW_MS - 20_000, // 40s cooldown remaining
    },
    oracleDatum: {
      version: 1,
      offer: DEMO_ASSETS.ADA.id,
      ask: DEMO_ASSETS.IAG.id,
      offer_decimals: 6,
      ask_decimals: 6,
      numerator: "652",
      denominator: "145", // ~4.49655 IAG per ADA
      observed_at_ms: DEMO_REFERENCE_NOW_MS - 31_000,
      sequence: 1941,
    },
    offerAsset: DEMO_ASSETS.ADA,
    askAsset: DEMO_ASSETS.IAG,
    holdings: [
      {
        asset: DEMO_ASSETS.ADA,
        vaultFreeAtoms: "42000000000", // 42,000 ADA free in vault
        escrowCommittedAtoms: "8004000000", // 8,000 ADA offer + 2 ADA deposit + 2 ADA fee
        targetWeightPct: 55,
      },
      {
        asset: DEMO_ASSETS.IAG,
        vaultFreeAtoms: "164000000000", // 164,000 IAG free in vault
        escrowCommittedAtoms: "0",
        targetWeightPct: 45,
      },
    ],
    demoPortfolioValueUsd: 56_382.61,
    demoVaultFreeValueUsd: 51_164.0,
    demoEscrowCommittedValueUsd: 5_218.61,
    lastRebalanceAtMs: DEMO_REFERENCE_NOW_MS - 14 * 3_600_000,
    lastRebalanceSummary: "Pending escrow fill: 8,000.00 ADA -> min 35,699.31 IAG",
    isDemoData: true,
  },
  {
    id: "vault-ada-snek-03",
    name: "Defensive Reserve · ADA / SNEK",
    threadNftPolicy: "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f",
    threadNftName: "1a98b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2",
    vaultRef: {
      transaction_id: "demo_utxo_bbdd8a97fea19e87a9bc9d5d9a63445a609b07679ffa8ff8a389d3b3c04e",
      output_index: 0,
    },
    datum: {
      version: 4,
      owner: {
        type: "VerificationKey",
        hash: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c",
      },
      payout: "addr_test1qzm8d3k9w2p7x4n6r5t8v1y0z3c5m7j9k2l4p6q8r0s2t4u6v8w0x2y4z6",
      policy: {
        oracle: {
          policy: "c22e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabb02",
          name: "4f5241434c455f4144415f534e454b",
          script: "887766554433221100ffeeddccbbaa99887766554433221100ffeedd",
          updater: {
            type: "VerificationKey",
            hash: "d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2",
          },
          offer: DEMO_ASSETS.ADA.id,
          ask: DEMO_ASSETS.SNEK.id,
          offer_decimals: 6,
          ask_decimals: 0,
        },
        adapter_script: "445566778899aabbccddeeff00112233445566778899aabbccddeeff",
        order_marker_policy: "7766554433221100aabbccddeeff99887766554433221100aabbccdd",
        max_oracle_age_ms: 120_000,
        max_validity_ms: 180_000,
        max_order_lifetime_ms: 1_200_000,
        max_slippage_bps: 150,
        max_trades_per_day: 2,
        max_trade_lovelace: "5000000000",
        max_daily_lovelace: "10000000000",
        max_batcher_fee_lovelace: "2000000",
        max_order_deposit_lovelace: "2000000",
        min_vault_lovelace: "5000000",
        max_trade_bps: 2500,
        cooldown_ms: 60_000,
      },
      policy_version: 5,
      agent: null, // Revoked by owner
      nonce: 6,
      budget_day: DEMO_UTC_DAY,
      trades_used: 2,
      lovelace_used: "10000000000", // Exhausted 10,000 / 10,000 ADA
      status: { tag: "Idle" },
      last_execution_end_ms: null,
    },
    oracleDatum: {
      version: 1,
      offer: DEMO_ASSETS.ADA.id,
      ask: DEMO_ASSETS.SNEK.id,
      offer_decimals: 6,
      ask_decimals: 0,
      numerator: "6520",
      denominator: "41",
      observed_at_ms: DEMO_REFERENCE_NOW_MS - 310_000, // Stale (> 120s)
      sequence: 812,
    },
    offerAsset: DEMO_ASSETS.ADA,
    askAsset: DEMO_ASSETS.SNEK,
    holdings: [
      {
        asset: DEMO_ASSETS.ADA,
        vaultFreeAtoms: "26000000000", // 26,000 ADA
        escrowCommittedAtoms: "0",
        targetWeightPct: 80,
      },
      {
        asset: DEMO_ASSETS.SNEK,
        vaultFreeAtoms: "1050000", // 1,050,000 SNEK (0 decimals)
        escrowCommittedAtoms: "0",
        targetWeightPct: 20,
      },
    ],
    demoPortfolioValueUsd: 21_257.0,
    demoVaultFreeValueUsd: 21_257.0,
    demoEscrowCommittedValueUsd: 0,
    lastRebalanceAtMs: DEMO_REFERENCE_NOW_MS - 26 * 3_600_000,
    lastRebalanceSummary: "Agent revoked by owner · Daily budget exhausted",
    isDemoData: true,
  },
];

export const DEMO_PROPOSALS: StrategyProposal[] = [
  {
    id: "prop-001",
    vaultId: "vault-ada-usdm-01",
    vaultName: "Core Treasury · ADA / USDM",
    createdAtMs: DEMO_REFERENCE_NOW_MS - 8 * 60_000,
    status: "ELIGIBLE",
    reason:
      "Off-chain Quant Engine proposed spot rebalance (illustrative +2.40% vs. 60% demo reference) after risk, expected return, and cost evaluation. All on-chain VaultPolicy bounds, oracle freshness, and 30-observation history gate satisfied.",
    observationCount: 42,
    minRequiredObservations: 30,
    currentDriftBps: 240,
    driftThresholdBps: 150,
    offerTicker: "ADA",
    askTicker: "USDM",
    offerDecimals: 6,
    askDecimals: 6,
    mandatoryMinOutAtoms: "4195620000", // ceil(6500 ADA * 163/250 * 0.99)
    intent: {
      vault_ref: DEMO_VAULTS[0].vaultRef,
      expected_nonce: 14,
      policy_version: 3,
      oracle_ref: {
        transaction_id: "demo_oracle_ref_4182_ada_usdm",
        output_index: 0,
      },
      oracle_sequence: 4182,
      offer: DEMO_ASSETS.ADA.id,
      ask: DEMO_ASSETS.USDM.id,
      offered_atoms: "6500000000", // 6,500 ADA
      min_out_atoms: "4195620000",
      order_expires_at_ms: DEMO_REFERENCE_NOW_MS + 1_500_000,
      expires_at_ms: DEMO_REFERENCE_NOW_MS + 120_000,
    },
    isDemoData: true,
  },
  {
    id: "prop-002",
    vaultId: "vault-ada-iag-02",
    vaultName: "Systematic Spot · ADA / IAG",
    createdAtMs: DEMO_REFERENCE_NOW_MS - 22 * 60_000,
    status: "POLICY_VIOLATION",
    reason:
      "Blocked by M01 invariant: Vault status is PendingRebalance (single pending order limit) and proposed 4,500 ADA exceeds remaining 3,000 ADA daily budget.",
    observationCount: 36,
    minRequiredObservations: 30,
    currentDriftBps: 310,
    driftThresholdBps: 200,
    offerTicker: "ADA",
    askTicker: "IAG",
    offerDecimals: 6,
    askDecimals: 6,
    mandatoryMinOutAtoms: "20080862069",
    intent: null,
    isDemoData: true,
  },
  {
    id: "prop-003",
    vaultId: "vault-ada-snek-03",
    vaultName: "Defensive Reserve · ADA / SNEK",
    createdAtMs: DEMO_REFERENCE_NOW_MS - 35 * 60_000,
    status: "HOLD_INSUFFICIENT_HISTORY",
    reason:
      "Quant Engine returned HOLD / INSUFFICIENT_HISTORY: only 18 valid oracle price observations recorded for directed pair ADA -> SNEK (minimum 30 required).",
    observationCount: 18,
    minRequiredObservations: 30,
    currentDriftBps: 190,
    driftThresholdBps: 200,
    offerTicker: "ADA",
    askTicker: "SNEK",
    offerDecimals: 6,
    askDecimals: 0,
    mandatoryMinOutAtoms: null,
    intent: null,
    isDemoData: true,
  },
];

export const DEMO_ACTIVITY: ActivityEvent[] = [
  {
    id: "act-101",
    vaultId: "vault-ada-iag-02",
    vaultName: "Systematic Spot · ADA / IAG",
    action: "SubmitRebalance",
    status: "DEMO_PENDING",
    timestampMs: DEMO_REFERENCE_NOW_MS - 7 * 60_000,
    nonceAfter: 9,
    policyVersionAfter: 2,
    oracleSequence: 1940,
    actor: "Agent",
    summary: "Submitted spot swap escrow: 8,000.00 ADA -> min 35,699.31 IAG",
    assetDelta: "-8,004.00 ADA to Escrow (incl. 2 ADA deposit + 2 ADA fee)",
    invariantNote:
      "PendingOrder escrowed (order_id bound, zero mint); gross budget debited once (8,000 ADA + 1 trade).",
    demoRefId: "demo_tx_submit_8a91c2f4",
    isDemoData: true,
  },
  {
    id: "act-102",
    vaultId: "vault-ada-usdm-01",
    vaultName: "Core Treasury · ADA / USDM",
    action: "SettleRebalance",
    status: "DEMO_CONFIRMED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 3 * 3_600_000,
    nonceAfter: 14,
    policyVersionAfter: 3,
    oracleSequence: 4170,
    actor: "Keeper",
    summary: "Atomic settlement filled above mandatory minimum net output",
    assetDelta: "+6,012.40 USDM, +2.00 ADA deposit returned to Vault",
    invariantNote:
      "PendingOrder settled; vault UTxO and pre-existing balances preserved atomically.",
    demoRefId: "demo_tx_settle_5d30e8a1",
    isDemoData: true,
  },
  {
    id: "act-103",
    vaultId: "vault-ada-usdm-01",
    vaultName: "Core Treasury · ADA / USDM",
    action: "SubmitRebalance",
    status: "DEMO_CONFIRMED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 3.2 * 3_600_000,
    nonceAfter: 13,
    policyVersionAfter: 3,
    oracleSequence: 4170,
    actor: "Agent",
    summary: "Submitted spot swap escrow: 9,250.00 ADA -> min 5,970.85 USDM",
    assetDelta: "-9,254.00 ADA to Escrow",
    invariantNote:
      "Oracle freshness verified (19s <= 120s); slippage cap 100 bps enforced.",
    demoRefId: "demo_tx_submit_2b19a7c0",
    isDemoData: true,
  },
  {
    id: "act-104",
    vaultId: "vault-ada-snek-03",
    vaultName: "Defensive Reserve · ADA / SNEK",
    action: "RevokeAgent",
    status: "DEMO_CONFIRMED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 9 * 3_600_000,
    nonceAfter: 6,
    policyVersionAfter: 5,
    actor: "Owner",
    summary: "Owner revoked agent credential (agent set to None)",
    assetDelta: "0 (balances and daily counters preserved)",
    invariantNote:
      "Policy version incremented to 5; all prior unsigned or queued intents invalidated.",
    demoRefId: "demo_tx_revoke_9f44d1e2",
    isDemoData: true,
  },
  {
    id: "act-105",
    vaultId: "vault-ada-snek-03",
    vaultName: "Defensive Reserve · ADA / SNEK",
    action: "SubmitRebalance",
    status: "POLICY_REJECTED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 10 * 3_600_000,
    nonceAfter: 5,
    policyVersionAfter: 4,
    oracleSequence: 812,
    actor: "Agent",
    summary: "Rejected pre-submission: Oracle observation stale (310s > 120s)",
    assetDelta: "0 (no state transition)",
    invariantNote:
      "M01 admission requires (U - 1) - observed_at_ms <= max_oracle_age_ms.",
    demoRefId: "demo_rej_stale_0041",
    isDemoData: true,
  },
  {
    id: "act-106",
    vaultId: "vault-ada-usdm-01",
    vaultName: "Core Treasury · ADA / USDM",
    action: "UpdatePolicy",
    status: "DEMO_CONFIRMED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 28 * 3_600_000,
    nonceAfter: 12,
    policyVersionAfter: 3,
    actor: "Owner",
    summary: "Tightened max_slippage_bps from 150 bps to 100 bps",
    assetDelta: "0 (owner & immutable payout preserved)",
    invariantNote:
      "Executed in Idle state; daily counters preserved without reset.",
    demoRefId: "demo_tx_policy_7a10b3c9",
    isDemoData: true,
  },
  {
    id: "act-107",
    vaultId: "vault-ada-usdm-01",
    vaultName: "Core Treasury · ADA / USDM",
    action: "Deposit",
    status: "DEMO_CONFIRMED",
    timestampMs: DEMO_REFERENCE_NOW_MS - 72 * 3_600_000,
    nonceAfter: 11,
    policyVersionAfter: 2,
    actor: "Donor",
    summary: "Capital deposit into Core Treasury vault",
    assetDelta: "+25,000.00 ADA",
    invariantNote:
      "Positive asset delta verified; Thread NFT continuity preserved.",
    demoRefId: "demo_tx_deposit_4e88c0a2",
    isDemoData: true,
  },
];

export const DEMO_PORTFOLIO_HISTORY: PortfolioHistoryPoint[] = [
  { date: "Nov 12", totalUsd: 184_200, vaultFreeUsd: 184_200, escrowUsd: 0 },
  { date: "Nov 16", totalUsd: 187_650, vaultFreeUsd: 187_650, escrowUsd: 0 },
  { date: "Nov 20", totalUsd: 183_900, vaultFreeUsd: 179_100, escrowUsd: 4_800 },
  { date: "Nov 24", totalUsd: 190_400, vaultFreeUsd: 190_400, escrowUsd: 0 },
  { date: "Nov 28", totalUsd: 193_120, vaultFreeUsd: 193_120, escrowUsd: 0 },
  { date: "Dec 02", totalUsd: 191_850, vaultFreeUsd: 186_400, escrowUsd: 5_450 },
  { date: "Dec 06", totalUsd: 196_900, vaultFreeUsd: 196_900, escrowUsd: 0 },
  { date: "Dec 10", totalUsd: 199_889.61, vaultFreeUsd: 194_671.0, escrowUsd: 5_218.61 },
];

export const DEMO_ORACLE_OBSERVATIONS: Record<string, OracleObservationPoint[]> = {
  "vault-ada-usdm-01": [
    { sequence: 4173, time: "14:00", price: 0.638, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4174, time: "14:30", price: 0.641, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4175, time: "15:00", price: 0.644, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4176, time: "15:30", price: 0.642, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4177, time: "16:00", price: 0.647, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4178, time: "16:30", price: 0.649, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4179, time: "17:00", price: 0.651, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4180, time: "17:20", price: 0.654, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4181, time: "17:40", price: 0.650, upperBand: 0.665, lowerBand: 0.625 },
    { sequence: 4182, time: "18:00", price: 0.652, upperBand: 0.665, lowerBand: 0.625 },
  ],
  "vault-ada-iag-02": [
    { sequence: 1935, time: "15:00", price: 4.41, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1936, time: "15:30", price: 4.44, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1937, time: "16:00", price: 4.46, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1938, time: "16:30", price: 4.48, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1939, time: "17:00", price: 4.51, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1940, time: "17:30", price: 4.49, upperBand: 4.60, lowerBand: 4.30 },
    { sequence: 1941, time: "18:00", price: 4.50, upperBand: 4.60, lowerBand: 4.30 },
  ],
};
