import type { BackingId, Db, SampleFrame, SourceId, TakeId, Tick } from "./ids.ts";

/** A region of an audio source placed on the song timeline. */
export interface Take {
  id: TakeId;
  sourceId: SourceId;
  startTick: Tick;
  /** First source frame that plays. */
  trimStart: SampleFrame;
  /** Source frame where playback stops (exclusive); clamped to the source length when mixing. */
  trimEnd: SampleFrame;
  gainDb: Db;
  muted: boolean;
}

export interface Mix {
  backingId: BackingId | null;
  backingGainDb: Db;
  takes: readonly Take[];
  limiter: boolean;
}
