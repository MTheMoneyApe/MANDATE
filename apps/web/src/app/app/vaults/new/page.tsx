import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { CreateVaultWizard } from "@/components/vault/create-vault-wizard";
import { TxCapabilityGate } from "@/components/vault/tx-capability-gate";
import { TxReviewPanel } from "@/components/vault/tx-review-panel";
import { DEMO_REFERENCE_NOW_MS } from "@/lib/adapters";

export const metadata: Metadata = {
  title: "Create Vault",
  description:
    "Step-by-step demo flow and M05-C fail-closed transaction review for configuring a policy-controlled MANDATE smart vault on Cardano.",
};

export default function CreateVaultPage() {
  return (
    <div className="space-y-6">
      <div className="border-b border-border-subtle pb-5 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
            Create Smart Vault
          </h1>
          <Badge variant="demo">DEMO FLOW · SIGNING DISABLED (PREPROD)</Badge>
        </div>
        <p className="text-xs text-fg-secondary max-w-2xl">
          Configure owner credentials, directed spot pair, on-chain financial
          policies, and optional agent permissions aligned with ABI v3 / M02-D.
          Preprod and Mainnet signing and submission remain disabled.
        </p>
      </div>

      <TxCapabilityGate
        action="CreateVault"
        referenceNowMs={DEMO_REFERENCE_NOW_MS}
      />

      <TxReviewPanel
        title="CreateVault Transaction Review"
        actions={["CreateVault"]}
      />

      <CreateVaultWizard />
    </div>
  );
}
