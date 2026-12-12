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

export { VaultBuilders, vaultDeployment, type VaultDeployment, type VaultPolicy } from "./vault/builders.js";
export { VaultAdminBuilders, type VaultAgent } from "./vault/admin.js";
export { oracleDeployment, oracleFeedData, type FeedObservation } from "./vault/oracle.js";
export { VaultLifecycleBuilders, escrowDeployment, markerName } from "./vault/lifecycle.js";
