import { expect } from "vitest";
import { PPQ } from "../domain/ids.ts";
import type { Delivery } from "./types.ts";

/** Every syllable sits on the 16th grid, in order, without overlap, inside the delivery's bars. */
export function expectPlayable(
  delivery: Delivery,
  syllableCount: number,
  beatsPerBar: number,
): void {
  const sixteenth = PPQ / 4;
  const end = delivery.bars * beatsPerBar * PPQ;
  expect(delivery.syllables).toHaveLength(syllableCount);
  let previousEnd = 0;
  for (const s of delivery.syllables) {
    expect(s.startTick % sixteenth).toBe(0);
    expect(s.durationTicks % sixteenth).toBe(0);
    expect(s.durationTicks).toBeGreaterThan(0);
    expect(s.startTick).toBeGreaterThanOrEqual(previousEnd);
    previousEnd = s.startTick + s.durationTicks;
  }
  expect(previousEnd).toBeLessThanOrEqual(end);
}
