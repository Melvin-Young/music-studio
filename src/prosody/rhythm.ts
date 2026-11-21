import { PPQ, tick, ticksToSeconds } from "../domain/ids.ts";
import type { Delivery, DeliveryName, Meter, PlacedSyllable, StressMark } from "./types.ts";

export interface Syllable {
  readonly tokenIndex: number;
  readonly stress: StressMark;
}

const SIXTEENTH = PPQ / 4;
/** Below this a sung syllable smears into the next, so fast tempos skip the finest subdivisions. */
const MIN_SYLLABLE_SECONDS = 0.09;
/** A syllable on a 16th offbeat ("e", "a") reads as busier than one on an 8th. */
const SIXTEENTH_OFFBEAT_PENALTY = 0.75;

const STRESS_WEIGHT: Readonly<Record<StressMark, number>> = { "1": 2, "2": 1, "0": -1, "?": 0 };

interface Grid {
  readonly barSlots: number;
  readonly beatsPerBar: number;
  readonly minGap: number;
}

/** Metric strength of a 16th slot: downbeat, then the mid-bar beat of an even meter, other beats, 8ths, 16ths. */
function strength(slot: number, grid: Grid): number {
  const inBar = slot % grid.barSlots;
  if (inBar === 0) return 4;
  if (inBar % 4 !== 0) return inBar % 2 === 0 ? 1 : 0.5;
  return grid.beatsPerBar % 2 === 0 && inBar === grid.barSlots / 2 ? 3 : 2;
}

interface Plan {
  readonly bars: 1 | 2;
  readonly minGap: number;
  readonly maxGap: number;
  /** Longest a syllable is held, in 16ths. */
  readonly hold: number;
  /** Rewards a stressed syllable this many 16ths ahead of a strong slot, for syncopation. */
  readonly anticipation: number;
  readonly allowed: (syllable: number, slot: number) => boolean;
}

function slotScore(stress: StressMark, slot: number, plan: Plan, grid: Grid): number {
  const offbeat = slot % 2 === 1 ? SIXTEENTH_OFFBEAT_PENALTY : 0;
  return STRESS_WEIGHT[stress] * strength(slot + plan.anticipation, grid) - offbeat;
}

/**
 * Picks increasing 16th slots, gaps within [minGap, maxGap], that put the heaviest stresses on
 * the strongest slots. Dynamic programming over (syllable, slot); null when nothing fits.
 */
function align(syllables: readonly Syllable[], plan: Plan, grid: Grid): number[] | null {
  const total = plan.bars * grid.barSlots;
  const n = syllables.length;
  const from = new Int32Array(n * total).fill(-1);
  let best = new Float64Array(total).fill(Number.NEGATIVE_INFINITY);
  for (let slot = 0; slot < total; slot++) {
    if (plan.allowed(0, slot)) {
      best[slot] = slotScore((syllables[0] as Syllable).stress, slot, plan, grid);
    }
  }
  for (let i = 1; i < n; i++) {
    const next = new Float64Array(total).fill(Number.NEGATIVE_INFINITY);
    for (let slot = 0; slot < total; slot++) {
      if (!plan.allowed(i, slot)) continue;
      let bestPrevious = Number.NEGATIVE_INFINITY;
      for (let gap = plan.minGap; gap <= plan.maxGap && slot - gap >= 0; gap++) {
        const previous = best[slot - gap] as number;
        if (previous > bestPrevious) {
          bestPrevious = previous;
          from[i * total + slot] = slot - gap;
        }
      }
      if (bestPrevious > Number.NEGATIVE_INFINITY) {
        next[slot] = bestPrevious + slotScore((syllables[i] as Syllable).stress, slot, plan, grid);
      }
    }
    best = next;
  }
  let end = -1;
  for (let slot = 0; slot + plan.minGap <= total; slot++) {
    if ((best[slot] as number) > (end < 0 ? Number.NEGATIVE_INFINITY : (best[end] as number))) {
      end = slot;
    }
  }
  if (end < 0) return null;
  const slots = [end];
  for (let i = n - 1; i > 0; i--) slots.unshift(from[i * total + (slots[0] as number)] as number);
  return slots;
}

function place(
  name: DeliveryName,
  syllables: readonly Syllable[],
  slots: readonly number[],
  plan: Plan,
  grid: Grid,
): Delivery {
  const total = plan.bars * grid.barSlots;
  const placed: PlacedSyllable[] = syllables.map((s, i) => {
    const start = slots[i] as number;
    const room = (slots[i + 1] ?? total) - start;
    return {
      tokenIndex: s.tokenIndex,
      stress: s.stress,
      startTick: tick(start * SIXTEENTH),
      durationTicks: tick(Math.min(room, plan.hold) * SIXTEENTH),
    };
  });
  return { name, bars: plan.bars, syllables: placed };
}

const anywhere = (): boolean => true;

/** Constant spacing (quarters, else 8ths, else 16ths), shifted to land the most stress on beats. */
function even(syllables: readonly Syllable[], grid: Grid): Delivery | null {
  const n = syllables.length;
  for (const bars of [1, 2] as const) {
    const total = bars * grid.barSlots;
    for (const spacing of [4, 2, 1]) {
      if (spacing < grid.minGap || n * spacing > total) continue;
      const plan: Plan = {
        bars,
        minGap: spacing,
        maxGap: spacing,
        hold: spacing,
        anticipation: 0,
        allowed: anywhere,
      };
      let bestSlots: number[] = [];
      let bestScore = Number.NEGATIVE_INFINITY;
      for (let offset = 0; offset + n * spacing <= total; offset++) {
        const slots = syllables.map((_, i) => offset + i * spacing);
        const score = syllables.reduce(
          (sum, s, i) => sum + slotScore(s.stress, slots[i] as number, plan, grid),
          0,
        );
        if (score > bestScore) {
          bestScore = score;
          bestSlots = slots;
        }
      }
      return place("even", syllables, bestSlots, plan, grid);
    }
  }
  return null;
}

/** Unstressed syllables before the first primary stress lead into the downbeat of bar two. */
function pickup(syllables: readonly Syllable[], grid: Grid): Delivery | null {
  const firstStress = syllables.findIndex((s) => s.stress === "1");
  if (firstStress <= 0) return null;
  const plan: Plan = {
    bars: 2,
    minGap: grid.minGap,
    maxGap: 4,
    hold: 4,
    anticipation: 0,
    allowed: (i, slot) =>
      i < firstStress ? slot < grid.barSlots : i > firstStress || slot === grid.barSlots,
  };
  const slots = align(syllables, plan, grid);
  return slots === null ? null : place("pickup", syllables, slots, plan, grid);
}

/**
 * Stresses pushed an 8th ahead of the beat and held short. One bar only when the line leaves at
 * least an 8th spare, since a bar the syllables fill exactly has nothing to push against.
 */
function syncopated(syllables: readonly Syllable[], grid: Grid): Delivery | null {
  const plan: Plan = {
    bars: syllables.length * grid.minGap <= grid.barSlots - 2 ? 1 : 2,
    minGap: grid.minGap,
    maxGap: 4,
    hold: 2,
    anticipation: 2,
    allowed: anywhere,
  };
  const slots = align(syllables, plan, grid);
  return slots === null ? null : place("syncopated", syllables, slots, plan, grid);
}

/** Two bars, no syllable shorter than an 8th, stresses held up to a half note. */
function stretched(syllables: readonly Syllable[], grid: Grid): Delivery | null {
  const plan: Plan = {
    bars: 2,
    minGap: Math.max(2, grid.minGap),
    maxGap: 8,
    hold: 8,
    anticipation: 0,
    allowed: anywhere,
  };
  const slots = align(syllables, plan, grid);
  return slots === null ? null : place("stretched", syllables, slots, plan, grid);
}

/**
 * Up to four candidate ways to sing the syllables across one or two bars on a 16th grid.
 * Throws RangeError for a tempo or meter no song can have.
 */
export function deliveries(syllables: readonly Syllable[], meter: Meter): Delivery[] {
  const { bpm, beatsPerBar } = meter;
  if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError(`invalid bpm ${bpm}`);
  if (!Number.isInteger(beatsPerBar) || beatsPerBar < 1 || beatsPerBar > 16) {
    throw new RangeError(`invalid beats per bar ${beatsPerBar}`);
  }
  if (syllables.length === 0) return [];
  const minGap =
    [1, 2, 4].find((s) => ticksToSeconds(tick(s * SIXTEENTH), bpm) >= MIN_SYLLABLE_SECONDS) ?? 4;
  const grid: Grid = { barSlots: beatsPerBar * 4, beatsPerBar, minGap };
  const candidates: Delivery[] = [];
  const seen = new Set<string>();
  for (const build of [even, pickup, syncopated, stretched]) {
    const delivery = build(syllables, grid);
    if (delivery === null) continue;
    const rhythm = JSON.stringify([delivery.bars, delivery.syllables]);
    if (seen.has(rhythm)) continue;
    seen.add(rhythm);
    candidates.push(delivery);
  }
  return candidates;
}
