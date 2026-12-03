import { BACKINGS } from "../../audio/backings/catalog.ts";
import { DEFAULT_BPM } from "../../audio/mixdown.ts";
import { frameCount, type PcmBuffer } from "../../audio/pcm.ts";
import { decodeWav } from "../../audio/wav.ts";
import {
  type BackingId,
  dbToGain,
  type SourceId,
  type TakeId,
  ticksToSeconds,
} from "../../domain/ids.ts";
import type { LyricSnapshot } from "../../domain/lyrics";
import { audible, hasSolo } from "../../domain/MixArrangement.ts";
import type { Mix, Take } from "../../domain/mix.ts";
import type { SingCue } from "../../domain/singCues";
import type { FrameRange } from "../../domain/sources.ts";
import type { WorkspaceAudioSource } from "../data/repository.ts";
import { renderBacking, renderPreview } from "./audioWorker.ts";
import { prepareVocal } from "./MixVocal.ts";
import { ensureAudioRunning, setPlaybackSession } from "./session.ts";
import { decodeLargeWav } from "./sourcesDecode";

/**
 * Compressed recordings decode at this fixed rate on every device, so a source's stored
 * sampleRate and lengthFrames always match what a later decode produces. WAV keeps its own rate.
 */
export const DECODE_SAMPLE_RATE = 48_000;

let context: AudioContext | null = null;

/** Created on first use, which is always inside a tap, so browsers allow it to start. */
export function audioContext(): AudioContext {
  context ??= new AudioContext();
  return context;
}

const isWav = (mimeType: string) => /wav|wave/i.test(mimeType);

export async function decodeRecording(bytes: ArrayBuffer, mimeType: string): Promise<PcmBuffer> {
  if (isWav(mimeType) && bytes.byteLength >= 1024 * 1024) {
    const decoded = await decodeLargeWav(bytes);
    if ("pcm" in decoded) return decoded.pcm;
    bytes = decoded.unsupported;
  } else if (isWav(mimeType)) {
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

export function loadSource(
  source: Pick<WorkspaceAudioSource, "url" | "label" | "storageId" | "mimeType">,
): Promise<PcmBuffer> {
  const url = source.url;
  if (url === null) return Promise.reject(new Error(`${source.label} is no longer stored`));
  let pcm = sourcePcm.get(source.storageId);
  if (!pcm) {
    pcm = fetch(url)
      .then((response) => {
        if (!response.ok)
          throw new Error(`Could not load ${source.label} (HTTP ${response.status})`);
        return response.arrayBuffer();
      })
      .then((bytes) => decodeRecording(bytes, source.mimeType));
    sourcePcm.set(source.storageId, pcm);
    pcm.catch(() => sourcePcm.delete(source.storageId));
  }
  return pcm;
}

const audioBuffers = new WeakMap<PcmBuffer, AudioBuffer>();
const toAudioBuffer = (ctx: BaseAudioContext, pcm: PcmBuffer): AudioBuffer => {
  const cached = audioBuffers.get(pcm);
  if (cached) return cached;
  const buffer = ctx.createBuffer(
    pcm.channels.length,
    Math.max(1, frameCount(pcm)),
    pcm.sampleRate,
  );
  for (const [c, channel] of pcm.channels.entries()) {
    buffer.copyToChannel(new Float32Array(channel), c);
  }
  audioBuffers.set(pcm, buffer);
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
  cursor: number;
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
  buffers: Map<TakeId, AudioBuffer>;
  backing: AudioBuffer | null;
}

const IDLE: TransportState = {
  target: null,
  cursor: 0,
  origin: 0,
  duration: 0,
  loading: false,
  error: null,
};
/** Short ramps keep level changes free of clicks. */
const RAMP_SECONDS = 0.02;
/** Lead time so every node of a start lands on the same audio frame. */
const SCHEDULE_AHEAD = 0.05;

let state: TransportState = IDLE;
let nodes: AudioScheduledSourceNode[] = [];
let live: LiveMix | null = null;
let preparing: Mix | null = null;
let punching = false;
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
    if (state.target === null || state.loading || context === null) return state.cursor;
    return Math.max(state.cursor, Math.min(state.duration, context.currentTime - state.origin));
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
  preparing = null;
  punching = false;
}

function armEnd(seconds: number) {
  clearTimeout(endTimer);
  const mine = generation;
  endTimer = setTimeout(
    () => {
      if (mine === generation) resetTransport();
    },
    seconds * 1000 + 100,
  );
}

export function resetTransport() {
  generation++;
  silence();
  setPlaybackSession(false);
  set(IDLE);
}

export function stop() {
  const position = transport.position();
  const wasMix = state.target?.kind === "mix";
  const duration = state.duration;
  resetTransport();
  if (wasMix) set({ ...IDLE, cursor: position, duration });
}

export function cueMix(seconds: number, duration: number) {
  resetTransport();
  set({ ...IDLE, cursor: seconds, duration });
}

/** Starts `target`; anything already playing stops first. */
async function begin(
  target: PlayTarget,
  prepare: (ctx: AudioContext) => Promise<(at: number) => number>,
  from = 0,
  countIn?: MixCountIn,
) {
  const mine = ++generation;
  silence();
  set({ ...IDLE, cursor: from, target, loading: true });
  try {
    setPlaybackSession(true);
    const ctx = audioContext();
    await ensureAudioRunning(ctx);
    if (mine !== generation) return;
    const start = await prepare(ctx);
    if (mine !== generation) return;
    if (ctx.state !== "running") {
      throw new Error("Audio was interrupted. Return to this tab and tap Play again.");
    }
    const first = ctx.currentTime + SCHEDULE_AHEAD;
    const downbeat = first + (countIn ? countIn.beats * countIn.beatSeconds : 0);
    const duration = start(downbeat);
    if (countIn) scheduleCountIn(ctx, countIn, first, downbeat);
    set({
      target,
      cursor: from,
      origin: downbeat - from,
      duration,
      loading: false,
      error: null,
    });
    armEnd(Math.max(0, duration - from) + downbeat - ctx.currentTime);
  } catch (error) {
    if (mine !== generation) return;
    silence();
    setPlaybackSession(false);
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
  if (take.vocalChain)
    return { at: ticksToSeconds(take.startTick, bpm), offset: 0, length: buffer.duration };
  const offset = take.trimStart / buffer.sampleRate;
  const end = Math.min(take.trimEnd / buffer.sampleRate, buffer.duration);
  return { at: ticksToSeconds(take.startTick, bpm), offset, length: Math.max(0, end - offset) };
};

/** Schedules the mix from `from` seconds into the song and returns its total length. */
function scheduleMix(
  ctx: AudioContext,
  mix: LiveMix,
  from: number,
  startAt = ctx.currentTime + SCHEDULE_AHEAD,
): number {
  const solo = hasSolo(mix.mix.takes);
  const bpm = bpmOf(mix.mix.backingId);
  let duration = 0;
  mix.backingGain = null;
  if (mix.backing) {
    const node = ctx.createBufferSource();
    node.buffer = mix.backing;
    const gain = ctx.createGain();
    gain.gain.value = solo ? 0 : dbToGain(mix.mix.backingGainDb);
    node.connect(gain).connect(ctx.destination);
    if (from < mix.backing.duration) node.start(startAt, from);
    nodes.push(node);
    mix.backingGain = gain;
    duration = mix.backing.duration;
  }
  mix.takes = [];
  for (const take of mix.mix.takes) {
    const buffer = mix.buffers.get(take.id);
    if (!buffer) continue;
    const window = takeWindow(take, buffer, bpm);
    duration = Math.max(duration, window.at + window.length);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = audible(take, solo) ? dbToGain(take.gainDb) : 0;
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

interface MixCountIn {
  beats: number;
  beatSeconds: number;
  onScheduled: (downbeat: number) => void;
}

function scheduleCountIn(ctx: AudioContext, count: MixCountIn, first: number, downbeat: number) {
  for (let beat = 0; beat < count.beats; beat++) {
    const at = first + beat * count.beatSeconds;
    const click = ctx.createOscillator();
    const gain = ctx.createGain();
    click.frequency.value = beat === 0 ? 1050 : 760;
    gain.gain.setValueAtTime(0.12, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.055);
    click.connect(gain).connect(ctx.destination);
    click.start(at);
    click.stop(at + 0.06);
    nodes.push(click);
  }
  count.onScheduled(downbeat);
}

export function playMix(
  mix: Mix,
  sources: readonly WorkspaceAudioSource[],
  from = state.target === null ? state.cursor : 0,
  countIn?: MixCountIn,
) {
  return begin(
    { kind: "mix" },
    async (ctx) => {
      preparing = mix;
      punching = !!countIn;
      const byId = new Map(sources.map((s) => [s.id, s]));
      const buffers = new Map<TakeId, AudioBuffer>();
      await Promise.all(
        mix.takes.map(async (take) => {
          const source = byId.get(take.sourceId);
          if (!source) throw new Error("A recording in this mix is unavailable.");
          const { pcm } = await prepareVocal(take, await loadSource(source));
          buffers.set(take.id, toAudioBuffer(ctx, pcm));
        }),
      );
      const backing = mix.backingId ? toAudioBuffer(ctx, await renderBacking(mix.backingId)) : null;
      return (at) => {
        preparing = null;
        live = { mix, backingGain: null, takes: [], buffers, backing };
        return scheduleMix(ctx, live, from, at);
      };
    },
    from,
    countIn,
  );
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
  if (context === null || state.target?.kind !== "mix" || punching) return;
  if (preparing && preparing !== mix && JSON.stringify(preparing) !== JSON.stringify(mix)) {
    void playMix(mix, sources, transport.position());
    return;
  }
  if (!live) return;
  const ctx = context;
  const current = live;
  if (
    mix.backingId !== current.mix.backingId ||
    mix.takes.some((t) => {
      const previous = current.mix.takes.find((p) => p.id === t.id);
      return (
        !previous ||
        previous.sourceId !== t.sourceId ||
        previous.vocalChain !== t.vocalChain ||
        (t.vocalChain && !sameTiming(t, previous))
      );
    })
  ) {
    void playMix(mix, sources, transport.position());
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
  const solo = hasSolo(mix.takes);
  current.backingGain?.gain.setTargetAtTime(
    solo ? 0 : dbToGain(mix.backingGainDb),
    ctx.currentTime,
    RAMP_SECONDS,
  );
  mix.takes.forEach((take, i) => {
    const playing = current.takes[i];
    if (!playing) return;
    playing.take = take;
    playing.gain.gain.setTargetAtTime(
      audible(take, solo) ? dbToGain(take.gainDb) : 0,
      ctx.currentTime,
      RAMP_SECONDS,
    );
  });
}
