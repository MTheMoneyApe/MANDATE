import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatAtoms(
  atoms: string | bigint,
  decimals: number,
  maxFractionDigits = 2
): string {
  const value = typeof atoms === "bigint" ? atoms : BigInt(atoms);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const fraction = abs % divisor;

  const wholeFormatted = whole.toLocaleString("en-US");
  if (maxFractionDigits === 0 || decimals === 0) {
    return `${negative ? "-" : ""}${wholeFormatted}`;
  }

  const fracPadded = fraction.toString().padStart(decimals, "0");
  const fracSliced = fracPadded.slice(0, Math.min(decimals, maxFractionDigits));
  return `${negative ? "-" : ""}${wholeFormatted}.${fracSliced}`;
}

export function formatAda(lovelace: string | bigint, decimals = 2): string {
  return `${formatAtoms(lovelace, 6, decimals)} ADA`;
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

export function formatDurationMs(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  const hours = ms / 3_600_000;
  return hours % 1 === 0 ? `${hours}h` : `${hours.toFixed(1)}h`;
}

export function formatUtcTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function formatRelativeAge(ms: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - ms);
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function shortHash(hash: string, lead = 8, tail = 6): string {
  if (hash.length <= lead + tail + 3) return hash;
  return `${hash.slice(0, lead)}...${hash.slice(-tail)}`;
}
