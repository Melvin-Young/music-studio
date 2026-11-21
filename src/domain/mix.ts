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
  takes: Take[];
  limiter: boolean;
}

export type MixValueError =
  | { kind: "invalid-take-value"; takeId: TakeId; field: keyof Take }
  | {
      kind: "invalid-backing-gain";
    };

/** Level range the UI offers; anything outside it is a corrupt or hostile write. */
export const MIN_GAIN_DB = -60;
export const MAX_GAIN_DB = 12;

const isFrame = (n: number): boolean => Number.isSafeInteger(n) && n >= 0;
const isGain = (n: number): boolean => Number.isFinite(n) && n >= MIN_GAIN_DB && n <= MAX_GAIN_DB;

/** Rejects mixes that would make mixdown allocate nonsense (NaN, negative, or reversed ranges). */
export function checkMixValues(mix: Mix): MixValueError | null {
  if (!isGain(mix.backingGainDb)) return { kind: "invalid-backing-gain" };
  for (const take of mix.takes) {
    const bad = (field: keyof Take): MixValueError => ({
      kind: "invalid-take-value",
      takeId: take.id,
      field,
    });
    if (!isFrame(take.startTick)) return bad("startTick");
    if (!isFrame(take.trimStart)) return bad("trimStart");
    if (!isFrame(take.trimEnd) || take.trimEnd <= take.trimStart) return bad("trimEnd");
    if (!isGain(take.gainDb)) return bad("gainDb");
  }
  return null;
}
