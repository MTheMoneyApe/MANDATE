import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { CreateVaultWizard } from "@/components/vault/create-vault-wizard";

export const metadata: Metadata = {
  title: "Create Vault",
  description:
    "Step-by-step demo flow for configuring a policy-controlled MANDATE smart vault on Cardano.",
};

export default function CreateVaultPage() {
  return (
    <div className="space-y-6">
      <div className="border-b border-border-subtle pb-5 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
            Create Smart Vault
          </h1>
          <Badge variant="demo">DEMO FLOW · NO LIVE SIGNING</Badge>
        </div>
        <p className="text-xs text-fg-secondary max-w-2xl">
          Configure owner credentials, directed spot pair, on-chain financial
          policies, and optional agent permissions aligned with the M01 Vault
          Specification.
        </p>
      </div>

      <CreateVaultWizard />
    </div>
  );
}
