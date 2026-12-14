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
  MAX_ORACLE_RATIONAL,
  oracleDeployment,
  oracleFeedData,
  validateFeedObservation,
  type FeedObservation,
} from "./vault/oracle.js";
export {
  MinswapV2Adapter,
  minswapOrderDatumData,
  minswapV2AdapterDeployment,
  oracleRegistryEntryData,
  orderCancellerData,
  orderId,
  pendingOrderData,
  validateOrderCanceller,
  vaultSettingsData,
  type AssetId,
  type Credential,
  type LiquidityAdapter,
  type MinswapOrderDatum,
  type MinswapV2AdapterDeployment,
  type OracleRegistryEntry,
  type OrderCanceller,
  type PendingOrder,
  type VaultSettings,
} from "./vault/minswap-adapter.js";
export {
  markerName,
  VaultLifecycleBuilders,
  type SubmitRebalanceInput,
} from "./vault/lifecycle.js";
