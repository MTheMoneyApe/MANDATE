import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg width="30" height="25" viewBox="0 0 100 82" aria-hidden="true">
        <path className="fill-fg-primary" d="M0 2 50 52 100 2V82H80V47L50 80 20 47V82H0Z" />
        <path fill="#52E5B2" d="M5 0H23L50 27 77 0H95L50 46Z" />
      </svg>
      <span className="text-sm font-semibold tracking-[0.14em]">MANDATE</span>
    </span>
  );
}
