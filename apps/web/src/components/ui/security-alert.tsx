import { AlertTriangle, ShieldAlert, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SecurityAlertItem } from "@/lib/types/ui";

const toneMap = {
  info: {
    container:
      "border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)]",
    Icon: Info,
  },
  warning: {
    container:
      "border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]",
    Icon: AlertTriangle,
  },
  critical: {
    container:
      "border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] text-[var(--status-critical)]",
    Icon: ShieldAlert,
  },
} as const;

export function SecurityAlert({
  alert,
  className,
}: {
  alert: SecurityAlertItem;
  className?: string;
}) {
  const { container, Icon } = toneMap[alert.severity];
  return (
    <div
      role={alert.severity === "critical" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-md border px-3.5 py-3 text-xs leading-relaxed",
        container,
        className
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold tracking-[-0.01em]">{alert.title}</span>
          <span className="font-mono text-[10px] uppercase opacity-80">
            {alert.code}
          </span>
        </div>
        <p className="text-fg-secondary dark:text-fg-secondary">{alert.detail}</p>
        {alert.actionBlocked && (
          <p className="font-mono text-[11px] font-medium">
            Blocked: {alert.actionBlocked}
          </p>
        )}
      </div>
    </div>
  );
}
