import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "neutral"
  | "positive"
  | "warning"
  | "critical"
  | "info"
  | "demo";

const styles: Record<BadgeVariant, string> = {
  neutral:
    "bg-subtle text-fg-secondary border border-border-subtle",
  positive:
    "bg-[var(--status-positive-bg)] text-[var(--status-positive)] border border-[var(--status-positive-border)]",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-[var(--status-warning-border)]",
  critical:
    "bg-[var(--status-critical-bg)] text-[var(--status-critical)] border border-[var(--status-critical-border)]",
  info:
    "bg-[var(--status-info-bg)] text-[var(--status-info)] border border-[var(--status-info-border)]",
  demo:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-[var(--status-warning-border)] font-mono uppercase tracking-[0.06em]",
};

export function Badge({
  children,
  variant = "neutral",
  className,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}
