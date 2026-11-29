import { type Db, db, dbToGain, ticksToSeconds } from "../domain/ids.ts";
import { audible, hasSolo } from "../domain/MixArrangement.ts";
import type { Take } from "../domain/mix.ts";
import type { BackingSpec } from "./backings/spec.ts";
import { limitInPlace } from "./limiter.ts";
import { frameCount, type PcmBuffer } from "./pcm.ts";

/** Tempo used to place takes when there is no backing to take it from. */
export const DEFAULT_BPM = 120;
export const LIMITER_CEILING_DB = db(-1);

export interface MixdownInput {
  backing: PcmBuffer | null;
  /** Supplies the tempo that converts take ticks to time. */
  backingSpec: BackingSpec | null;
  backingGainDb: Db;
  takes: readonly { take: Take; pcm: PcmBuffer }[];
  limiter: boolean;
  sampleRate: number;
}

interface Placement {
  pcm: PcmBuffer;
  /** Output frame the first source frame lands on. */
  outStart: number;
  srcStart: number;
  /** Exclusive. */
  srcEnd: number;
  gain: number;
  outFrames: number;
}

const place = (
  pcm: PcmBuffer,
  outStart: number,
  srcStart: number,
  srcEndRequested: number,
  gain: number,
  sampleRate: number,
): Placement => {
  const srcEnd = Math.min(srcEndRequested, frameCount(pcm));
  const start = Math.min(srcStart, srcEnd);
  const outFrames = Math.round(((srcEnd - start) * sampleRate) / pcm.sampleRate);
  return { pcm, outStart, srcStart: start, srcEnd, gain, outFrames };
};

/**
 * Adds a placement into the output bus. Different sample rates are converted by linear
 * interpolation: cheap and deterministic, with mild high-frequency loss that is acceptable for
 * voice takes over a backing. Mono sources feed both channels; sources with more than two channels
 * contribute only their first two.
 */
const addPlacement = (
  bus: readonly [Float64Array, Float64Array],
  p: Placement,
  sampleRate: number,
) => {
  const step = p.pcm.sampleRate / sampleRate;
  const sources = [p.pcm.channels[0], p.pcm.channels[1] ?? p.pcm.channels[0]];
  const last = p.srcEnd - 1;
  bus.forEach((out, c) => {
    const src = sources[c];
    if (src === undefined) return;
    for (let j = 0; j < p.outFrames; j++) {
      const pos = p.srcStart + j * step;
      const i0 = Math.min(Math.floor(pos), last);
      const i1 = Math.min(i0 + 1, last);
      const frac = pos - Math.floor(pos);
      const s = (src[i0] ?? 0) * (1 - frac) + (src[i1] ?? 0) * frac;
      const o = p.outStart + j;
      out[o] = (out[o] ?? 0) + s * p.gain;
    }
  });
};

export const mixdown = (input: MixdownInput): PcmBuffer => {
  const { sampleRate } = input;
  const bpm = input.backingSpec?.bpm ?? DEFAULT_BPM;
  const placements: Placement[] = [];
  const solo = hasSolo(input.takes.map((t) => t.take));
  if (input.backing !== null && !solo) {
    const gain = dbToGain(input.backingGainDb);
    placements.push(place(input.backing, 0, 0, frameCount(input.backing), gain, sampleRate));
  }
  for (const { take, pcm } of input.takes) {
    if (!audible(take, solo)) continue;
    const outStart = Math.round(ticksToSeconds(take.startTick, bpm) * sampleRate);
    placements.push(
      place(pcm, outStart, take.trimStart, take.trimEnd, dbToGain(take.gainDb), sampleRate),
    );
  }

  const frames = placements.reduce((max, p) => Math.max(max, p.outStart + p.outFrames), 0);
  const bus = [new Float64Array(frames), new Float64Array(frames)] as const;
  for (const p of placements) addPlacement(bus, p, sampleRate);
  if (input.limiter) limitInPlace(bus, sampleRate, dbToGain(LIMITER_CEILING_DB));
  return { sampleRate, channels: bus.map((ch) => Float32Array.from(ch)) };
};
