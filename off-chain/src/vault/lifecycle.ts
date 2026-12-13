import {
  type IFetcher,
  type ISubmitter,
  type NetworkInput,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";

import {
  buildCancelRebalanceTx,
  buildSettleRebalanceTx,
  buildSubmitRebalanceTx,
  type VaultDeployment,
} from "./builders.js";
import {
  type AssetId,
  type LiquidityAdapter,
  minswapV2AdapterDeployment,
  type OrderCanceller,
  orderId,
  type VaultSettings,
} from "./minswap-adapter.js";

type Window = { lowerSlot: number; upperSlot: number };

export type SubmitRebalanceInput = Window & {
  settingsUtxo: UTxO;
  settings?: VaultSettings;
  oracle: UTxO;
  offer: AssetId;
  ask: AssetId;
  offered: bigint;
  minimum: bigint;
  deadlineMs: bigint;
  intentExpiryMs: bigint;
  batcherFeeLovelace: bigint;
  depositLovelace?: bigint;
  canceller: OrderCanceller;
};

/** Alias for `orderId` (MANDATE_ORDER_V1 domain hash). */
export const markerName = orderId;

export { minswapV2AdapterDeployment, orderId };

export class VaultLifecycleBuilders {
  private readonly builder: TxBuilder;

  constructor(
    network: NetworkInput,
    provider: IFetcher & ISubmitter,
    private readonly payer: TxWallet,
    private readonly adapter: LiquidityAdapter,
    private readonly vaultReference?: UTxO,
  ) {
    this.builder = new TxBuilder({ network, provider });
  }

  submit(vault: VaultDeployment, input: UTxO, intent: SubmitRebalanceInput) {
    return buildSubmitRebalanceTx({
      builder: this.builder,
      payer: this.payer,
      deployment: vault,
      vaultUtxo: input,
      vaultReference: this.vaultReference,
      settingsUtxo: intent.settingsUtxo,
      settings: intent.settings,
      oracleUtxo: intent.oracle,
      adapter: this.adapter,
      offer: intent.offer,
      ask: intent.ask,
      offered: intent.offered,
      minimum: intent.minimum,
      deadlineMs: intent.deadlineMs,
      intentExpiryMs: intent.intentExpiryMs,
      batcherFeeLovelace: intent.batcherFeeLovelace,
      orderDepositLovelace: intent.depositLovelace,
      canceller: intent.canceller,
      lowerSlot: intent.lowerSlot,
      upperSlot: intent.upperSlot,
    });
  }

  settle(
    vault: VaultDeployment,
    current: UTxO,
    adapterUtxos: UTxO | UTxO[],
    window: Window,
    received: bigint,
  ) {
    return buildSettleRebalanceTx({
      builder: this.builder,
      payer: this.payer,
      deployment: vault,
      vaultUtxo: current,
      vaultReference: this.vaultReference,
      adapter: this.adapter,
      adapterUtxos: Array.isArray(adapterUtxos) ? adapterUtxos : [adapterUtxos],
      received,
      lowerSlot: window.lowerSlot,
      upperSlot: window.upperSlot,
    });
  }

  cancel(
    vault: VaultDeployment,
    current: UTxO,
    adapterUtxos: UTxO | UTxO[],
    window: Window,
    requireOwnerSignature?: boolean,
  ) {
    return buildCancelRebalanceTx({
      builder: this.builder,
      payer: this.payer,
      deployment: vault,
      vaultUtxo: current,
      vaultReference: this.vaultReference,
      adapter: this.adapter,
      adapterUtxos: Array.isArray(adapterUtxos) ? adapterUtxos : [adapterUtxos],
      requireOwnerSignature,
      lowerSlot: window.lowerSlot,
      upperSlot: window.upperSlot,
    });
  }
}
