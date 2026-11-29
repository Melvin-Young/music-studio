import { BACKINGS } from "../../audio/backings/catalog.ts";
import { DEFAULT_BPM } from "../../audio/mixdown.ts";
import { frameCount, type PcmBuffer } from "../../audio/pcm.ts";
import { decodeWav } from "../../audio/wav.ts";
import { type BackingId, dbToGain, type SourceId, ticksToSeconds } from "../../domain/ids.ts";
import type { LyricSnapshot } from "../../domain/lyrics";
import type { Mix, Take } from "../../domain/mix.ts";
import type { SingCue } from "../../domain/singCues";
import type { FrameRange } from "../../domain/sources.ts";
import type { WorkspaceAudioSource } from "../data/repository.ts";
import { renderBacking, renderPreview } from "./audioWorker.ts";

/**
 * Compressed recordings decode at this fixed rate on every device, so a source's stored
 * sampleRate and lengthFrames always match what a later decode produces. WAV keeps its own rate.
 */
export const DECODE_SAMPLE_RATE = 48_000;

let context: AudioContext | null = null;

/** Created on first use, which is always inside a tap, so browsers allow it to start. */
export function audioContext(): AudioContext {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

const isWav = (mimeType: string) => /wav|wave/i.test(mimeType);

export async function decodeRecording(bytes: ArrayBuffer, mimeType: string): Promise<PcmBuffer> {
  if (isWav(mimeType)) {
    try {
      return decodeWav(new Uint8Array(bytes));
    } catch {
      // A WAV codec decodeWav does not read still goes through the browser below.
    }
  }
  const offline = new OfflineAudioContext(1, 1, DECODE_SAMPLE_RATE);
  const buffer = await offline.decodeAudioData(bytes);
  return {
    sampleRate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)),
  };
}

const sourcePcm = new Map<string, Promise<PcmBuffer>>();

export function loadSource(source: WorkspaceAudioSource): Promise<PcmBuffer> {
  const url = source.url;
  if (url === null) return Promise.reject(new Error(`${source.label} is no longer stored`));
  let pcm = sourcePcm.get(source.storageId);
  if (!pcm) {
    pcm = fetch(url)
      .then((response) => response.arrayBuffer())
      .then((bytes) => decodeRecording(bytes, source.mimeType));
    sourcePcm.set(source.storageId, pcm);
    pcm.catch(() => sourcePcm.delete(source.storageId));
  }
  return pcm;
}

const toAudioBuffer = (ctx: BaseAudioContext, pcm: PcmBuffer): AudioBuffer => {
  const buffer = ctx.createBuffer(
    pcm.channels.length,
    Math.max(1, frameCount(pcm)),
    pcm.sampleRate,
  );
  for (const [c, channel] of pcm.channels.entries()) {
    buffer.copyToChannel(new Float32Array(channel), c);
  }
  return buffer;
};

export const bpmOf = (backingId: BackingId | null): number =>
  BACKINGS.find((b) => b.id === backingId)?.bpm ?? DEFAULT_BPM;

export type PlayTarget =
  | { kind: "song"; snapshot: LyricSnapshot; cues: SingCue[] }
  | { kind: "audition"; backingId: BackingId; fromBar?: number }
  | { kind: "mix" }
  | { kind: "source"; sourceId: SourceId };

export interface TransportState {
  target: PlayTarget | null;
  /** Context time at which position 0 of the target played. */
  origin: number;
  duration: number;
  loading: boolean;
  error: string | null;
}

interface LiveTake {
  take: Take;
  node: AudioBufferSourceNode;
  gain: GainNode;
}

interface LiveMix {
  mix: Mix;
  backingGain: GainNode | null;
  takes: LiveTake[];
  buffers: Map<SourceId, AudioBuffer>;
  backing: AudioBuffer | null;
}

const IDLE: TransportState = { target: null, origin: 0, duration: 0, loading: false, error: null };
/** Short ramps keep level changes free of clicks. */
const RAMP_SECONDS = 0.02;
/** Lead time so every node of a start lands on the same audio frame. */
const SCHEDULE_AHEAD = 0.05;

let state: TransportState = IDLE;
let nodes: AudioScheduledSourceNode[] = [];
let live: LiveMix | null = null;
let generation = 0;
let endTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const set = (next: TransportState) => {
  state = next;
  for (const listener of listeners) listener();
};

export const transport = {
  getState: (): TransportState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  position(): number {
    if (state.target === null || state.loading || context === null) return 0;
    return Math.max(0, Math.min(state.duration, context.currentTime - state.origin));
  },
};

function stopNodes() {
  for (const node of nodes) {
    node.onended = null;
    try {
      node.stop();
    } catch {
      // A node that never started has nothing to stop.
    }
    node.disconnect();
  }
  nodes = [];
}

function silence() {
  stopNodes();
  clearTimeout(endTimer);
  live = null;
}

function armEnd(seconds: number) {
  clearTimeout(endTimer);
  const mine = generation;
  endTimer = setTimeout(
    () => {
      if (mine === generation) stop();
    },
    seconds * 1000 + 100,
  );
}

export function stop() {
  generation++;
  silence();
  set(IDLE);
}

/** Starts `target`; anything already playing stops first. */
async function begin(target: PlayTarget, prepare: (ctx: AudioContext) => Promise<() => number>) {
  const mine = ++generation;
  silence();
  set({ ...IDLE, target, loading: true });
  try {
    const ctx = audioContext();
    const start = await prepare(ctx);
    if (mine !== generation) return;
    const duration = start();
    set({
      target,
      origin: ctx.currentTime + SCHEDULE_AHEAD,
      duration,
      loading: false,
      error: null,
    });
    armEnd(duration);
  } catch (error) {
    if (mine !== generation) return;
    silence();
    set({ ...IDLE, error: error instanceof Error ? error.message : String(error) });
  }
}

/** Plays `buffer`, or only `span` of it (seconds), and returns how long that lasts. */
function playBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  span = { offset: 0, length: buffer.duration },
): number {
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.connect(ctx.destination);
  node.start(ctx.currentTime + SCHEDULE_AHEAD, span.offset, span.length);
  nodes.push(node);
  return span.length;
}

export function playSong(url: string, snapshot: LyricSnapshot, cues: SingCue[]) {
  return begin({ kind: "song", snapshot, cues }, async (ctx) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("The take could not be loaded.");
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    return () => playBuffer(ctx, buffer);
  });
}

export function audition(backingId: BackingId, fromBar?: number) {
  const target = {
    kind: "audition" as const,
    backingId,
    ...(fromBar === undefined ? {} : { fromBar }),
  };
  return begin(target, async (ctx) => {
    const buffer = toAudioBuffer(ctx, await renderPreview(backingId, fromBar));
    return () => playBuffer(ctx, buffer);
  });
}

/** Plays the whole recording, or just `range` of it, e.g. where a lyric line came from. */
export function playSource(source: WorkspaceAudioSource, range?: FrameRange) {
  return begin({ kind: "source", sourceId: source.id }, async (ctx) => {
    const buffer = toAudioBuffer(ctx, await loadSource(source));
    if (!range) return () => playBuffer(ctx, buffer);
    const offset = Math.min(range.start / source.sampleRate, buffer.duration);
    const end = Math.min(range.end / source.sampleRate, buffer.duration);
    return () => playBuffer(ctx, buffer, { offset, length: Math.max(0, end - offset) });
  });
}

const takeWindow = (take: Take, buffer: AudioBuffer, bpm: number) => {
  const offset = take.trimStart / buffer.sampleRate;
  const end = Math.min(take.trimEnd / buffer.sampleRate, buffer.duration);
  return { at: ticksToSeconds(take.startTick, bpm), offset, length: Math.max(0, end - offset) };
};

/** Schedules the mix from `from` seconds into the song and returns its total length. */
function scheduleMix(ctx: AudioContext, mix: LiveMix, from: number): number {
  const startAt = ctx.currentTime + SCHEDULE_AHEAD;
  const bpm = bpmOf(mix.mix.backingId);
  let duration = 0;
  mix.backingGain = null;
  if (mix.backing) {
    const node = ctx.createBufferSource();
    node.buffer = mix.backing;
    const gain = ctx.createGain();
    gain.gain.value = dbToGain(mix.mix.backingGainDb);
    node.connect(gain).connect(ctx.destination);
    if (from < mix.backing.duration) node.start(startAt, from);
    nodes.push(node);
    mix.backingGain = gain;
    duration = mix.backing.duration;
  }
  mix.takes = [];
  for (const take of mix.mix.takes) {
    const buffer = mix.buffers.get(take.sourceId);
    if (!buffer) continue;
    const window = takeWindow(take, buffer, bpm);
    duration = Math.max(duration, window.at + window.length);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = take.muted ? 0 : dbToGain(take.gainDb);
    node.connect(gain).connect(ctx.destination);
    const skip = Math.max(0, from - window.at);
    if (skip < window.length) {
      node.start(
        startAt + Math.max(0, window.at - from),
        window.offset + skip,
        window.length - skip,
      );
    }
    nodes.push(node);
    mix.takes.push({ take, node, gain });
  }
  return duration;
}

export function playMix(mix: Mix, sources: readonly WorkspaceAudioSource[]) {
  return begin({ kind: "mix" }, async (ctx) => {
    const byId = new Map(sources.map((s) => [s.id, s]));
    const buffers = new Map<SourceId, AudioBuffer>();
    await Promise.all(
      mix.takes.map(async (take) => {
        const source = byId.get(take.sourceId);
        if (source) buffers.set(take.sourceId, toAudioBuffer(ctx, await loadSource(source)));
      }),
    );
    const backing = mix.backingId ? toAudioBuffer(ctx, await renderBacking(mix.backingId)) : null;
    return () => {
      live = { mix, backingGain: null, takes: [], buffers, backing };
      return scheduleMix(ctx, live, 0);
    };
  });
}

const sameTiming = (a: Take, b: Take) =>
  a.sourceId === b.sourceId &&
  a.startTick === b.startTick &&
  a.trimStart === b.trimStart &&
  a.trimEnd === b.trimEnd;

/**
 * Applies a mix edit to what is playing: level and mute changes ramp on the live nodes; timing,
 * backing, or take-set changes reschedule from the current position.
 */
export function updateLiveMix(mix: Mix, sources: readonly WorkspaceAudioSource[]) {
  if (live === null || context === null || state.target?.kind !== "mix") return;
  const ctx = context;
  const current = live;
  if (
    mix.backingId !== current.mix.backingId ||
    mix.takes.some((t) => !current.buffers.has(t.sourceId))
  ) {
    void playMix(mix, sources);
    return;
  }
  const sameShape =
    mix.takes.length === current.takes.length &&
    mix.takes.every((t, i) => {
      const playing = current.takes[i];
      return playing !== undefined && playing.take.id === t.id && sameTiming(playing.take, t);
    });
  current.mix = mix;
  if (!sameShape) {
    const position = transport.position();
    stopNodes();
    const duration = scheduleMix(ctx, current, position);
    set({ ...state, origin: ctx.currentTime + SCHEDULE_AHEAD - position, duration });
    armEnd(duration - position);
    return;
  }
  current.backingGain?.gain.setTargetAtTime(
    dbToGain(mix.backingGainDb),
    ctx.currentTime,
    RAMP_SECONDS,
  );
  mix.takes.forEach((take, i) => {
    const playing = current.takes[i];
    if (!playing) return;
    playing.take = take;
    playing.gain.gain.setTargetAtTime(
      take.muted ? 0 : dbToGain(take.gainDb),
      ctx.currentTime,
      RAMP_SECONDS,
    );
  });
}
