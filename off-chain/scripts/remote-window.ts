import type { TxBuilder } from "@meshsdk/core";
import type { Diagnostics } from "./remote-preprod-diagnostics.js";

export function checkWindow(
  clock: Pick<TxBuilder, "slotAt" | "timeAt">, observedMs: number, currentMs: number,
  diagnostics: Diagnostics, report: (line: string) => void,
) {
  diagnostics.enter("WINDOW_START");
  diagnostics.mark("ALIGNMENT");
  if (![observedMs, currentMs].every(Number.isSafeInteger)) throw new Error("Invalid observation clock");
  const lower = clock.slotAt(observedMs);
  const upper = lower + 60;
  const currentSlot = clock.slotAt(currentMs);
  const alignedMs = clock.timeAt(lower);
  const elapsedMs = currentMs - observedMs;
  const remainingSlots = upper - currentSlot;
  if (![lower, upper, currentSlot, alignedMs, elapsedMs, remainingSlots].every(Number.isSafeInteger)) {
    throw new Error("Invalid slot clock");
  }
  report(`M11_TIMING observedMs=${observedMs} currentMs=${currentMs} lowerSlot=${lower} upperSlot=${upper} currentSlot=${currentSlot} elapsedMs=${elapsedMs} remainingSlots=${remainingSlots} alignedMs=${alignedMs}`);
  if (alignedMs !== observedMs) throw new Error("Observation is not slot aligned");
  diagnostics.mark("FUTURE");
  if (lower > currentSlot) throw new Error("Observation is in the future");
  diagnostics.mark("EXPIRED");
  if (upper <= currentSlot) throw new Error("Observation window closed");
  return { lower, upper };
}
