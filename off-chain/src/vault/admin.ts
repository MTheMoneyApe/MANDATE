import {
  deserializeDatum,
  guard,
  type IFetcher,
  type ISubmitter,
  mConStr,
  mConStr0,
  type NetworkInput,
  output,
  type PartEntry,
  serializeData,
  spend,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import {
  payoutData,
  policyData,
  valueOf,
  type VaultDeployment,
  type VaultPolicy,
  vaultState,
  vaultScriptSource,
} from "./builders.js";

export type VaultAgent = { key: string; validUntilMs: bigint };
type SlotWindow = { lowerSlot: number; upperSlot: number };
type Recovery = { payout: string; amount: Record<string, bigint> };

export class VaultAdminBuilders {
  private readonly builder: TxBuilder;

  constructor(
    network: NetworkInput, provider: IFetcher & ISubmitter, private readonly payer: TxWallet,
    private readonly reference?: UTxO,
  ) {
    this.builder = new TxBuilder({ network, provider });
  }

  updatePolicy(deployment: VaultDeployment, utxo: UTxO, policy: VaultPolicy) {
    return this.build(deployment, utxo, 5, (fields) => {
      fields[3] = deserializeDatum<object>(serializeData(policyData(policy)));
    });
  }

  setAgent(deployment: VaultDeployment, utxo: UTxO, agent: VaultAgent, window: SlotWindow) {
    const encoded = mConStr0([mConStr0([agent.key, agent.validUntilMs])]);
    return this.build(deployment, utxo, 5, (fields) => {
      fields[5] = deserializeDatum<object>(serializeData(encoded));
    }, [validity({ invalidBefore: window.lowerSlot, invalidHereafter: window.upperSlot })]);
  }

  revokeAgent(deployment: VaultDeployment, utxo: UTxO) {
    return this.build(deployment, utxo, 4, clearAgent);
  }

  emergencyWithdraw(deployment: VaultDeployment, utxo: UTxO, recovery: Recovery) {
    return this.build(deployment, utxo, 6, clearAgent, [], recovery);
  }

  private async build(
    deployment: VaultDeployment,
    utxo: UTxO,
    action: 4 | 5 | 6,
    update: (fields: object[]) => void,
    extraParts: PartEntry[] = [],
    recovery?: Recovery,
  ) {
    const { fields, nonce } = vaultState(deployment, utxo);
    const policyVersion = fields[4];
    if (!("int" in policyVersion) || typeof policyVersion.int !== "bigint") {
      throw new Error("VaultDatum must contain an integer policy version");
    }
    const value = valueOf(utxo);
    const recoveryParts = [];
    if (recovery) {
      if (serializeData(fields[2], "JSON") !== serializeData(payoutData(recovery.payout))) {
        throw new Error("Recovery must pay the immutable VaultDatum payout");
      }
      const amounts = Object.entries(recovery.amount);
      if (amounts.length === 0) throw new Error("Recovery requires a positive amount");
      for (const [unit, amount] of amounts) {
        if (unit === deployment.unit || amount <= 0n || amount > (value[unit] ?? 0n)) {
          throw new Error("Recovery amount must come from the vault's spendable balance");
        }
        value[unit] -= amount;
        if (value[unit] === 0n) delete value[unit];
      }
      recoveryParts.push(output({ address: recovery.payout, value: recovery.amount, label: "recovery" }));
    }
    update(fields);
    fields[4] = { int: policyVersion.int + 1n };
    fields[6] = { int: nonce + 1n };
    return this.builder.build([
      guard.pubKey({ address: await this.payer.getChangeAddress() }),
      spend.plutus({ utxo, script: vaultScriptSource(deployment, this.reference), redeemer: { data: mConStr(action, []) } }),
      ...extraParts,
      output({
        address: deployment.address,
        value,
        datum: { type: "inline", data: { type: "JSON", content: { constructor: 0, fields } } },
        label: "vault",
      }),
      ...recoveryParts,
    ], { payer: this.payer });
  }
}

function clearAgent(fields: object[]) {
  fields[5] = { constructor: 1n, fields: [] };
}
