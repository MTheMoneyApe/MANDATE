"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ActivityEvent, ActivityStatus } from "@/lib/types/ui";
import { formatUtcTimestamp } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

const STATUS_FILTERS: { id: "ALL" | ActivityStatus; label: string }[] = [
  { id: "ALL", label: "All States" },
  { id: "DEMO_CONFIRMED", label: "Demo Confirmed" },
  { id: "DEMO_PENDING", label: "Demo Pending" },
  { id: "POLICY_REJECTED", label: "Policy Rejected" },
];

export function ActivityLedger({ events }: { events: ActivityEvent[] }) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | ActivityStatus>("ALL");
  const [vaultFilter, setVaultFilter] = useState<string>("ALL");
  const [expandedId, setExpandedId] = useState<string | null>(
    events[0]?.id ?? null
  );

  const uniqueVaults = useMemo(() => {
    const map = new Map<string, string>();
    for (const ev of events) {
      map.set(ev.vaultId, ev.vaultName);
    }
    return Array.from(map.entries());
  }, [events]);

  const filtered = useMemo(() => {
    return events.filter((ev) => {
      if (statusFilter !== "ALL" && ev.status !== statusFilter) return false;
      if (vaultFilter !== "ALL" && ev.vaultId !== vaultFilter) return false;
      return true;
    });
  }, [events, statusFilter, vaultFilter]);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter activity by status"
          className="flex flex-wrap gap-1.5"
        >
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border-subtle bg-surface text-fg-secondary hover:bg-subtle"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-2 text-xs text-fg-muted">
          <span>Vault</span>
          <select
            value={vaultFilter}
            onChange={(e) => setVaultFilter(e.target.value)}
            className="rounded-md border border-border-strong bg-surface px-2.5 py-1 text-xs text-fg-primary"
          >
            <option value="ALL">All Vaults</option>
            {uniqueVaults.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                <th className="w-8 px-3 py-3">
                  <span className="sr-only">Expand row</span>
                </th>
                <th className="px-3 py-3 font-medium">Action / Vault</th>
                <th className="px-3 py-3 font-medium">Actor</th>
                <th className="px-3 py-3 font-medium">Asset Delta</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle tabular-nums">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center">
                    <div className="mx-auto max-w-md space-y-2">
                      <p className="font-medium text-fg-primary">
                        {events.length === 0
                          ? "No activity events recorded yet."
                          : "No activity events match the active filters."}
                      </p>
                      <p className="text-fg-muted">
                        {events.length === 0
                          ? "Vault deployments, policy updates, and rebalance attempts will appear here."
                          : "Adjust the status or vault filter, or reset filters to view all recorded events."}
                      </p>
                      {(statusFilter !== "ALL" || vaultFilter !== "ALL") && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setStatusFilter("ALL");
                              setVaultFilter("ALL");
                            }}
                            className="inline-flex items-center rounded-md border border-border-strong bg-surface px-3 py-1 text-xs font-medium text-fg-primary transition-colors hover:bg-subtle cursor-pointer"
                          >
                            Reset filters
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((ev) => {
                const isExpanded = expandedId === ev.id;
                return (
                  <React.Fragment key={ev.id}>
                    <tr className="transition-colors hover:bg-subtle/40">
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-label={`Toggle details for ${ev.action} ${ev.id}`}
                          onClick={() =>
                            setExpandedId(isExpanded ? null : ev.id)
                          }
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-fg-muted hover:bg-subtle hover:text-fg-primary cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-mono font-medium text-fg-primary">
                          {ev.action}
                        </div>
                        <Link
                          href={`/app/vaults/${ev.vaultId}`}
                          className="text-[11px] text-fg-muted hover:text-fg-primary hover:underline"
                        >
                          {ev.vaultName}
                        </Link>
                      </td>
                      <td className="px-3 py-3 text-fg-secondary">{ev.actor}</td>
                      <td className="px-3 py-3 font-mono text-fg-primary">
                        {ev.assetDelta}
                      </td>
                      <td className="px-3 py-3">
                        <Badge
                          variant={
                            ev.status === "DEMO_CONFIRMED"
                              ? "positive"
                              : ev.status === "DEMO_PENDING"
                                ? "warning"
                                : "critical"
                          }
                        >
                          {ev.status.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[11px] text-fg-muted whitespace-nowrap">
                        {formatUtcTimestamp(ev.timestampMs)}
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-subtle/35">
                        <td colSpan={6} className="px-5 py-3.5">
                          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
                            <div className="sm:col-span-2">
                              <div className="text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                                Summary &amp; M01 Invariant Note
                              </div>
                              <p className="mt-1 text-fg-primary">{ev.summary}</p>
                              <p className="mt-0.5 text-fg-secondary">
                                {ev.invariantNote}
                              </p>
                            </div>
                            <div>
                              <div className="text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                                State Progression
                              </div>
                              <div className="mt-1 font-mono text-fg-primary">
                                Nonce: {ev.nonceAfter} · Policy v
                                {ev.policyVersionAfter}
                              </div>
                              {ev.oracleSequence && (
                                <div className="font-mono text-fg-muted">
                                  Oracle Seq: #{ev.oracleSequence}
                                </div>
                              )}
                            </div>
                            <div>
                              <div className="text-[11px] uppercase tracking-[0.05em] text-fg-muted">
                                Demo Reference ID
                              </div>
                              <div className="mt-1 break-all font-mono text-[11px] text-fg-secondary">
                                {ev.demoRefId}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
