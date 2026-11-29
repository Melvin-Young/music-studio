import { describe, expect, it } from "vitest";
import { mixdown } from "../audio/mixdown.ts";
import { editRegion } from "../ui/state/MixArrangement.ts";
import {
  type BackingId,
  db,
  type JobId,
  type SourceId,
  sampleFrame,
  type TakeId,
  tick,
} from "./ids.ts";
import { audible, hasSolo, playbackMix, snapTick } from "./MixArrangement.ts";
import type { Mix, Take } from "./mix.ts";

const take: Take = {
  id: "v" as TakeId,
  sourceId: "dry" as SourceId,
  trimStart: sampleFrame(0),
  trimEnd: sampleFrame(4),
  startTick: tick(0),
  gainDb: db(0),
  muted: false,
};
const pcm = { sampleRate: 44100, channels: [new Float32Array([0.125, 0.25, 0.375, 0.5])] };
describe("arrangement regions", () => {
  it("snaps on either side of a sixteenth and never before the first bar", () => {
    expect([-400, 0, 119, 120, 359, 360].map(snapTick)).toEqual([0, 0, 0, 240, 240, 480]);
  });
  it("preserves dry frames and isolates trimmed solos in the exported audio", () => {
    const trim = editRegion(take, {
      kind: "setTrim",
      trimStart: sampleFrame(1),
      trimEnd: sampleFrame(3),
    });
    const solo = editRegion(trim, { kind: "setSolo", solo: true });
    const mix = mixdown({
      backing: pcm,
      backingSpec: null,
      backingGainDb: db(0),
      takes: [
        { take, pcm },
        { take: solo, pcm },
      ],
      limiter: false,
      sampleRate: 44100,
    });
    expect([...(mix.channels[0] ?? [])]).toEqual([0.25, 0.375]);
    expect([...(pcm.channels[0] ?? [])]).toEqual([0.125, 0.25, 0.375, 0.5]);
    expect(take.trimStart).toBe(0);
    expect(audible({ ...solo, muted: true }, hasSolo([solo]))).toBe(false);
  });
  it("opens a full song as its own mix and keeps the original arrangement", () => {
    const job = "generated" as JobId;
    const full = { ...take, id: "song" as TakeId, sourceId: "song-generated" as SourceId };
    const mix: Mix = {
      backingId: "backing" as BackingId,
      backingGainDb: db(0),
      limiter: true,
      takes: [take],
      activeSong: job,
      songLanes: { [job]: { sampleRate: 48000, lengthFrames: sampleFrame(4), take: full } },
    };
    expect(playbackMix(mix)).toMatchObject({ backingId: null, takes: [full] });
    expect(playbackMix({ ...mix, activeSong: null })).toMatchObject({
      backingId: "backing",
      takes: [take],
    });
  });
});
