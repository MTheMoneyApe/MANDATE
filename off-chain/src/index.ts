// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { GiftCardContract, ProtocolSettings } from "mandate-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables, persisting the Settings deployment) live behind the
// "mandate-off-chain/node" subpath so they never reach a browser
// bundle.
export * from "./contract.js";
export * from "./settings.js";

export {
  buildCancelRebalanceTx,
  buildSettleRebalanceTx,
  buildSubmitRebalanceTx,
  initialVaultData,
  policyData,
  VAULT_ABI_VERSION,
  VaultBuilders,
  vaultDeployment,
  type CancelRebalanceParams,
  type SettleRebalanceParams,
  type SubmitRebalanceParams,
  type VaultDeployment,
  type VaultPolicy,
  type VaultSettingsRef,
} from "./vault/builders.js";
export { VaultAdminBuilders, type VaultAgent } from "./vault/admin.js";
export {
  bigintGcd,
  ceilQuote,
  CHARLI3_PRICE_SCALE,
  charli3FeedData,
  charli3ToFeedObservation,
  MAX_ORACLE_RATIONAL,
  oracleDeployment,
  oracleFeedData,
  parseOracleUtxoObservation,
  validateCharli3Observation,
  validateFeedObservation,
  type Charli3FeedObservation,
  type FeedObservation,
} from "./vault/oracle.js";
export {
  authorizationMethodData,
  extraDatumData,
  MANDATE_SETTINGS_TOKEN_NAME,
  MinswapV2Adapter,
  minswapOrderDatumData,
  minswapV2AdapterDeployment,
  oracleFormatData,
  oracleRegistryEntryData,
  orderCancellerData,
  orderId,
  orderStepData,
  pendingOrderData,
  scriptAddress,
  swapAmountData,
  validateOrderCanceller,
  vaultSettingsData,
  vaultSettingsDatumData,
  vaultSettingsDeployment,
  type AssetId,
  type AuthorizationMethod,
  type Credential,
  type ExpirySetting,
  type ExtraDatum,
  type LiquidityAdapter,
  type MinswapOrderDatum,
  type MinswapV2AdapterDeployment,
  type OracleFormat,
  type OracleRegistryEntry,
  type OrderCanceller,
  type OrderStep,
  type PendingOrder,
  type SwapAmount,
  type VaultSettings,
  type VaultSettingsDeployment,
} from "./vault/minswap-adapter.js";
export {
  markerName,
  VaultLifecycleBuilders,
  type SubmitRebalanceInput,
} from "./vault/lifecycle.js";
export {
  assertPreprodBlockfrostUrl,
  assertPreprodGenesis,
  assertPreprodNetwork,
  assertSubmitAllowed,
  BlockfrostPreprodClient,
  DEFAULT_BLOCKFROST_PREPROD_URL,
  discoverOracleObservation,
  discoverVaultUtxo,
  evaluateKeeperDecision,
  fetchQuantProposal,
  inspectVaultUtxo,
  PREPROD_NETWORK_MAGIC,
  runKeeperCycle,
  type EvaluateKeeperInput,
  type KeeperCycleReport,
  type KeeperDecision,
  type KeeperSubmitGuard,
  type PreprodBlockTip,
  type RebalanceProposal,
  type VaultInspection,
  type VaultStatus,
} from "./keeper/keeper.js";
