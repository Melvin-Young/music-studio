declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type ProjectId = Brand<string, "ProjectId">;
export type SourceId = Brand<string, "SourceId">;
export type LyricVersionId = Brand<string, "LyricVersionId">;
export type LineId = Brand<string, "LineId">;
export type BackingId = Brand<string, "BackingId">;
export type TakeId = Brand<string, "TakeId">;
export type JobId = Brand<string, "JobId">;

/** Position in an original recording, in samples per channel at that recording's rate. */
export type SampleFrame = Brand<number, "SampleFrame">;
/** Musical position; 960 ticks per quarter note. */
export type Tick = Brand<number, "Tick">;
export type Db = Brand<number, "Db">;

export const PPQ = 960;

export const sampleFrame = (n: number): SampleFrame => {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`invalid sample frame ${n}`);
  return n as SampleFrame;
};

export const tick = (n: number): Tick => {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`invalid tick ${n}`);
  return n as Tick;
};

export const db = (n: number): Db => {
  if (!Number.isFinite(n)) throw new RangeError(`invalid dB ${n}`);
  return n as Db;
};

export const ticksToSeconds = (t: Tick, bpm: number): number => (t / PPQ) * (60 / bpm);
export const secondsToTicks = (s: number, bpm: number): Tick =>
  tick(Math.round((s * bpm * PPQ) / 60));
export const dbToGain = (d: Db): number => 10 ** (d / 20);
