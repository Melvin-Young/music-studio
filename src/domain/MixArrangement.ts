import { PPQ, type SampleFrame, tick } from "./ids.ts";
import type { Mix, Take } from "./mix.ts";

/** Editing a generated song keeps its own region and the original vocal arrangement. */
export interface SongLane {
  take: Take;
  lengthFrames: SampleFrame;
  sampleRate: number;
}

export const SIXTEENTH = PPQ / 4;
export const snapTick = (value: number) =>
  tick(Math.max(0, Math.round(value / SIXTEENTH) * SIXTEENTH));
export const hasSolo = (takes: readonly Take[]) => takes.some((t) => t.solo);
export const audible = (take: Take, solo: boolean) => !take.muted && (!solo || !!take.solo);

export function playbackMix(mix: Mix): Mix {
  const song = mix.activeSong && mix.songLanes?.[mix.activeSong];
  return song
    ? {
        backingId: null,
        backingGainDb: mix.backingGainDb,
        limiter: mix.limiter,
        takes: [song.take],
      }
    : mix;
}
