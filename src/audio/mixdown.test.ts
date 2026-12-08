import { describe, expect, it } from "vitest";
import {
  type Db,
  db,
  dbToGain,
  type SourceId,
  sampleFrame,
  type TakeId,
  type Tick,
  tick,
} from "../domain/ids.ts";
import type { Take } from "../domain/mix.ts";
import { BACKINGS } from "./backings/catalog.ts";
import { mulberry32 } from "./dsp.ts";
import { mixdown } from "./mixdown.ts";
import { frameCount, type PcmBuffer, peakAbs } from "./pcm.ts";

const SR = 44100;
const spec = BACKINGS.find((b) => b.bpm === 140);
if (spec === undefined) throw new Error("expected a 140 bpm backing in the catalog");

const noiseBacking = (seconds: number, amplitude: number): PcmBuffer => {
  const rand = mulberry32(3);
  const frames = Math.round(seconds * SR);
  return {
    sampleRate: SR,
    channels: [0, 1].map(() =>
      Float32Array.from({ length: frames }, () => (rand() * 2 - 1) * amplitude),
    ),
  };
};

const LEAD_IN_SEC = 0.1;
const TONE_SEC = 0.5;

/** Mono: silence, then a 1 kHz cosine at amplitude 0.5 that starts at full height. */
const toneSource = (sampleRate: number): PcmBuffer => {
  const lead = Math.round(LEAD_IN_SEC * sampleRate);
  const frames = lead + Math.round(TONE_SEC * sampleRate);
  return {
    sampleRate,
    channels: [
      Float32Array.from({ length: frames }, (_, i) =>
        i < lead ? 0 : 0.5 * Math.cos((2 * Math.PI * 1000 * (i - lead)) / sampleRate),
      ),
    ],
  };
};

const toneTake = (sampleRate: number, startTick: Tick, gainDb: Db, muted = false): Take => ({
  id: "take-1" as TakeId,
  sourceId: "source-1" as SourceId,
  startTick,
  trimStart: sampleFrame(Math.round(LEAD_IN_SEC * sampleRate)),
  trimEnd: sampleFrame(Math.round((LEAD_IN_SEC + TONE_SEC) * sampleRate)),
  gainDb,
  muted,
});

const backingGainDb = db(-3);
const backingGain = dbToGain(backingGainDb);

/** Two beats at 140 bpm = 6/7 s = exactly 37800 frames at 44.1 kHz. */
const TAKE_TICK = tick(1920);
const TAKE_FRAME = 37800;

const firstDeparture = (out: Float32Array, backing: Float32Array): number =>
  out.findIndex((s, i) => Math.abs(s - (backing[i] ?? 0) * backingGain) > 1e-3);

describe("mixdown", () => {
  const backing = noiseBacking(2, 0.2);

  it("places a take at its tick and leaves the backing untouched before it", () => {
    const out = mixdown({
      backing,
      backingSpec: spec,
      backingGainDb,
      takes: [{ take: toneTake(SR, TAKE_TICK, db(0)), pcm: toneSource(SR) }],
      limiter: true,
      sampleRate: SR,
    });

    expect(out.sampleRate).toBe(SR);
    expect(frameCount(out)).toBe(frameCount(backing));
    out.channels.forEach((ch, c) => {
      const back = backing.channels[c] ?? new Float32Array();
      const onset = firstDeparture(ch, back);
      expect(Math.abs(onset - TAKE_FRAME)).toBeLessThanOrEqual(1);
      for (let i = 0; i < TAKE_FRAME - 1; i++) {
        if (ch[i] !== Math.fround((back[i] ?? 0) * backingGain)) {
          throw new Error(`channel ${c} frame ${i} differs from backing * gain`);
        }
      }
    });
  });

  it("applies take gain in dB", () => {
    const gainDb = db(-6);
    const out = mixdown({
      backing,
      backingSpec: spec,
      backingGainDb,
      takes: [{ take: toneTake(SR, TAKE_TICK, gainDb), pcm: toneSource(SR) }],
      limiter: false,
      sampleRate: SR,
    });
    const left = out.channels[0] ?? new Float32Array();
    const back = backing.channels[0] ?? new Float32Array();
    let peak = 0;
    for (let i = TAKE_FRAME; i < TAKE_FRAME + TONE_SEC * SR; i++) {
      peak = Math.max(peak, Math.abs((left[i] ?? 0) - (back[i] ?? 0) * backingGain));
    }
    expect(peak).toBeCloseTo(0.5 * dbToGain(gainDb), 4);
  });

  it("resamples a take recorded at another rate without moving or retuning it", () => {
    const out = mixdown({
      backing: null,
      backingSpec: spec,
      backingGainDb,
      takes: [{ take: toneTake(48000, TAKE_TICK, db(0)), pcm: toneSource(48000) }],
      limiter: false,
      sampleRate: SR,
    });
    expect(Math.abs(frameCount(out) - (TAKE_FRAME + TONE_SEC * SR))).toBeLessThanOrEqual(1);
    const left = out.channels[0] ?? new Float32Array();
    expect(firstDeparture(left, new Float32Array(left.length))).toBe(TAKE_FRAME);
    let crossings = 0;
    for (let i = TAKE_FRAME + 1; i < left.length; i++) {
      if (Math.sign(left[i] ?? 0) !== Math.sign(left[i - 1] ?? 0)) crossings++;
    }
    expect(Math.abs(crossings - 2 * 1000 * TONE_SEC)).toBeLessThanOrEqual(2);
  });

  it("extends the output to the end of a take that runs past the backing", () => {
    const lateTick = tick(960 * 4);
    const out = mixdown({
      backing,
      backingSpec: spec,
      backingGainDb,
      takes: [{ take: toneTake(SR, lateTick, db(0)), pcm: toneSource(SR) }],
      limiter: false,
      sampleRate: SR,
    });
    expect(frameCount(out)).toBe(2 * TAKE_FRAME + TONE_SEC * SR);
  });

  it("skips muted takes", () => {
    const out = mixdown({
      backing,
      backingSpec: spec,
      backingGainDb,
      takes: [{ take: toneTake(SR, tick(960 * 4), db(0), true), pcm: toneSource(SR) }],
      limiter: false,
      sampleRate: SR,
    });
    expect(frameCount(out)).toBe(frameCount(backing));
    expect(
      firstDeparture(
        out.channels[0] ?? new Float32Array(),
        backing.channels[0] ?? new Float32Array(),
      ),
    ).toBe(-1);
  });

  it("holds the -1 dBFS ceiling on a clipped mix only when the limiter is on", () => {
    const hot: PcmBuffer = {
      sampleRate: SR,
      channels: [0, 1].map((c) =>
        Float32Array.from(
          { length: SR },
          (_, i) => 3 * Math.sin((2 * Math.PI * (110 + c) * i) / SR),
        ),
      ),
    };
    const input = {
      backing: hot,
      backingSpec: spec,
      backingGainDb: db(0),
      takes: [{ take: toneTake(SR, TAKE_TICK, db(0)), pcm: toneSource(SR) }],
      sampleRate: SR,
    };
    const ceiling = dbToGain(db(-1));
    const limited = mixdown({ ...input, limiter: true });
    expect(peakAbs(limited)).toBeLessThanOrEqual(ceiling);
    expect(peakAbs(limited)).toBeGreaterThan(ceiling * 0.99);
    expect(peakAbs(mixdown({ ...input, limiter: false }))).toBeGreaterThan(3);
  });
});
