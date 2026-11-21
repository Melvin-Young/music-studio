import { describe, expect, it } from "vitest";
import { frameCount, type PcmBuffer, peakAbs } from "../pcm.ts";
import { BACKINGS } from "./catalog.ts";
import { BACKING_SAMPLE_RATE, renderBacking, renderBackingPreview } from "./render.ts";

const fnv1a = (pcm: PcmBuffer): number => {
  let h = 0x811c9dc5;
  for (const ch of pcm.channels) {
    for (const byte of new Uint8Array(ch.buffer, ch.byteOffset, ch.byteLength)) {
      h = Math.imul(h ^ byte, 0x01000193);
    }
  }
  return h >>> 0;
};

const rmsDb = (pcm: PcmBuffer): number => {
  let sum = 0;
  for (const ch of pcm.channels) for (const s of ch) sum += s * s;
  return 10 * Math.log10(sum / (frameCount(pcm) * pcm.channels.length));
};

describe("backing catalog", () => {
  it("has six backings with unique ids, 60-90 s long", () => {
    expect(BACKINGS).toHaveLength(6);
    expect(new Set(BACKINGS.map((b) => b.id)).size).toBe(6);
    for (const spec of BACKINGS) {
      const seconds = (spec.bars * spec.meter[0] * 60) / spec.bpm;
      expect(seconds, spec.id).toBeGreaterThanOrEqual(60);
      expect(seconds, spec.id).toBeLessThanOrEqual(90);
    }
  });

  it("starts each backing with a section and puts the hook on a section boundary", () => {
    for (const spec of BACKINGS) {
      const starts = spec.sections.map((s) => s.startBar);
      expect(starts[0], spec.id).toBe(0);
      expect(starts, spec.id).toEqual([...starts].sort((a, b) => a - b));
      expect(
        starts.every((bar) => bar < spec.bars),
        spec.id,
      ).toBe(true);
      expect(starts, spec.id).toContain(spec.hookBar);
    }
  });
});

describe.each(BACKINGS.map((spec) => [spec.id, spec] as const))("renderBacking %s", (_, spec) => {
  it("renders the declared length, audibly, within full scale, identically every time", () => {
    const first = renderBacking(spec);
    const second = renderBacking(spec);
    const expectedFrames = ((spec.bars * spec.meter[0] * 60) / spec.bpm) * BACKING_SAMPLE_RATE;

    expect(first.sampleRate).toBe(44100);
    expect(first.channels).toHaveLength(2);
    expect(Math.abs(frameCount(first) - expectedFrames)).toBeLessThanOrEqual(1);
    expect(rmsDb(first)).toBeGreaterThan(-30);
    expect(peakAbs(first)).toBeLessThanOrEqual(1);
    expect(fnv1a(second)).toBe(fnv1a(first));

    const bars = 4;
    const preview = renderBackingPreview(spec, spec.hookBar, bars);
    const barFrames = expectedFrames / spec.bars;
    const offset = Math.round(spec.hookBar * barFrames);
    expect(Math.abs(frameCount(preview) - bars * barFrames)).toBeLessThanOrEqual(1);
    preview.channels.forEach((ch, c) => {
      expect(ch).toEqual(first.channels[c]?.subarray(offset, offset + ch.length));
    });
  }, 30_000);
});

describe("renderBackingPreview", () => {
  const spec = BACKINGS[0];
  if (spec === undefined) throw new Error("catalog is empty");

  it("stops at the end of the song", () => {
    const preview = renderBackingPreview(spec, spec.bars - 1, 8);
    const barFrames = ((spec.meter[0] * 60) / spec.bpm) * BACKING_SAMPLE_RATE;
    expect(Math.abs(frameCount(preview) - barFrames)).toBeLessThanOrEqual(1);
  });

  it("rejects a start bar outside the song", () => {
    expect(() => renderBackingPreview(spec, spec.bars, 1)).toThrow(RangeError);
    expect(() => renderBackingPreview(spec, -1, 1)).toThrow(RangeError);
  });
});
