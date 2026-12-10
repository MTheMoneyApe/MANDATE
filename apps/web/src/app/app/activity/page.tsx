import type { Metadata } from "next";
import { mandateAdapter } from "@/lib/adapters";
import { Badge } from "@/components/ui/badge";
import { ActivityLedger } from "@/components/activity/activity-ledger";

export const metadata: Metadata = {
  title: "Activity Ledger",
  description:
    "Audit log of MANDATE vault state transitions, policy updates, and rejection events (Demo Data).",
};

export default function ActivityPage() {
  const events = mandateAdapter.getActivity();

  return (
    <div className="space-y-6">
      <div className="border-b border-border-subtle pb-5 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-[-0.025em] text-fg-primary sm:text-2xl">
            Activity Ledger
          </h1>
          <Badge variant="demo">DEMO DATA</Badge>
        </div>
        <p className="text-xs text-fg-muted">
          Chronological audit trail of vault transitions, nonce progression, and
          on-chain policy checks. Demo identifiers are used in place of live
          Cardano transaction hashes.
        </p>
      </div>

      <ActivityLedger events={events} />
    </div>
  );
}
