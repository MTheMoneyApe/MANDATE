import type { Metadata } from "next";

import { CreateVaultWizard } from "@/components/vault/create-vault-wizard";
import { TxCapabilityGate } from "@/components/vault/tx-capability-gate";
import { TxReviewPanel } from "@/components/vault/tx-review-panel";
import { DEMO_REFERENCE_NOW_MS } from "@/lib/adapters";

export const metadata: Metadata = {
  title: "Create Vault",
  description:
    "Configure a demo vault and review unsigned transactions on Cardano.",
};

export default function CreateVaultPage() {
  return (
    <div className="space-y-6">
      <div className="border-b border-border-subtle pb-5 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
            Create Smart Vault
          </h1>
        </div>
        <p className="text-xs text-fg-secondary max-w-2xl">
          Choose a trading pair and set limits for an optional agent. The demo
          generates an unsigned ABI v4 preview.
        </p>
      </div>

      <TxCapabilityGate
        action="CreateVault"
        referenceNowMs={DEMO_REFERENCE_NOW_MS}
      />

      <CreateVaultWizard />

      <TxReviewPanel
        title="CreateVault Transaction Review"
        actions={["CreateVault"]}
      />
    </div>
  );
}
