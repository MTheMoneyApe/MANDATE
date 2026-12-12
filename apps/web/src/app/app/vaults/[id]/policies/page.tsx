import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { mandateAdapter } from "@/lib/adapters";
import { Badge } from "@/components/ui/badge";
import { PolicyEditor } from "@/components/vault/policy-editor";
import { TxCapabilityGate } from "@/components/vault/tx-capability-gate";
import { TxReviewPanel } from "@/components/vault/tx-review-panel";

export function generateStaticParams() {
  return mandateAdapter.getVaults().map((v) => ({ id: v.id }));
}

export default async function VaultPoliciesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const vault = mandateAdapter.getVaultById(id);
  if (!vault) notFound();

  const allVaults = mandateAdapter.getVaults();

  return (
    <div className="space-y-6">
      <div className="space-y-4 border-b border-border-subtle pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href={`/app/vaults/${vault.id}`}
            className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Vault Details
          </Link>
          <div className="flex flex-wrap items-center gap-1.5">
            {allVaults.map((v) => (
              <Link
                key={v.id}
                href={`/app/vaults/${v.id}/policies`}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  v.id === vault.id
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border-subtle bg-surface text-fg-secondary hover:bg-subtle"
                }`}
              >
                {v.offerAsset.ticker}/{v.askAsset.ticker}
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
              Agent Policies · {vault.name}
            </h1>
            <Badge variant="demo">DEMO DATA</Badge>
          </div>
          <p className="text-xs text-fg-muted">
            Deterministic M01 policy parameters enforced on-chain during
            SubmitRebalance admission.
          </p>
        </div>
      </div>

      <TxCapabilityGate
        action="UpdatePolicy"
        vault={vault}
        referenceNowMs={mandateAdapter.referenceNowMs}
      />

      <TxReviewPanel
        vault={vault}
        title="Agent & Policy Transaction Review"
        actions={["RegisterAgent", "RotateAgent", "UpdatePolicy"]}
      />

      <PolicyEditor vault={vault} />
    </div>
  );
}
