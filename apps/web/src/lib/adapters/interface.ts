import type {
  ActivityEvent,
  OracleObservationPoint,
  PortfolioHistoryPoint,
  StrategyProposal,
  VaultRecord,
} from "@/lib/types/ui";

/**
 * Replaceable data adapter interface.
 *
 * M05 Checkpoint A ships with `MockMandateAdapter` backed by static DEMO DATA.
 * Future checkpoints will implement a read-only indexer/Blockfrost/Ogmios adapter
 * conforming to this exact contract without changing UI components.
 */
export interface MandateDataAdapter {
  readonly mode: "demo";
  readonly referenceNowMs: number;
  getVaults(): VaultRecord[];
  getVaultById(id: string): VaultRecord | undefined;
  getProposals(): StrategyProposal[];
  getActivity(vaultId?: string): ActivityEvent[];
  getPortfolioHistory(): PortfolioHistoryPoint[];
  getOracleObservations(vaultId: string): OracleObservationPoint[];
}
