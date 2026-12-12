import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className="shrink-0 text-fg-primary"
      >
        <rect
          x="1.5"
          y="1.5"
          width="17"
          height="17"
          rx="2.5"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M5.5 14V6L10 10.5L14.5 6V14"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>
      <span className="text-sm font-semibold tracking-[0.14em] text-fg-primary">
        MANDATE
      </span>
    </span>
  );
}
