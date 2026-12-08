import { hashSeed, mulberry32 } from "../dsp.ts";
import type { PcmBuffer } from "../pcm.ts";
import { type BackingSpec, CHORD_INTERVALS, type Chord } from "./spec.ts";
import { VOICES, type VoiceName } from "./voices.ts";

export const BACKING_SAMPLE_RATE = 44100;

const STEPS_PER_BAR = 16;

interface ScheduledNote {
  voice: VoiceName;
  startSec: number;
  holdSec: number;
  midi: number;
  vel: number;
  gain: number;
  pan: number;
  duck: number;
  seed: number;
}

interface Hit {
  step: number;
  lengthSteps: number;
  symbol: string;
}

const parseSteps = (steps: string): Hit[] => {
  if (steps.length === 0 || steps.length % STEPS_PER_BAR !== 0) {
    throw new Error(`step pattern length ${steps.length} is not a whole number of bars`);
  }
  const hits: Hit[] = [];
  for (let i = 0; i < steps.length; i++) {
    const symbol = steps[i] ?? ".";
    if (symbol === "." || symbol === "-") continue;
    let lengthSteps = 1;
    while (steps[i + lengthSteps] === "-") lengthSteps++;
    hits.push({ step: i, lengthSteps, symbol });
  }
  return hits;
};

/** Pitch-class `pc` placed in the octave [low, low + 12). */
const fold = (pc: number, low: number): number => low + ((((pc - low) % 12) + 12) % 12);

const chordTones = (chord: Chord, low: number): number[] =>
  CHORD_INTERVALS[chord.quality].map((i) => fold(chord.root + i, low)).sort((a, b) => a - b);

export const barSeconds = (spec: BackingSpec): number => (spec.meter[0] * 60) / spec.bpm;

const barFrame = (spec: BackingSpec, bar: number): number =>
  Math.round(bar * barSeconds(spec) * BACKING_SAMPLE_RATE);

/** Expands the arrangement into absolute-time notes. Pure: every note carries its own seed. */
const arrange = (spec: BackingSpec): ScheduledNote[] => {
  const notes: ScheduledNote[] = [];
  const beatSec = 60 / spec.bpm;
  const barSec = barSeconds(spec);
  const stepSec = barSec / STEPS_PER_BAR;
  const stepStart = (bar: number, step: number): number =>
    bar * barSec + step * stepSec + (step % 2 === 1 ? spec.swing * stepSec : 0);
  const chordAt = (bar: number): Chord => {
    const chord = spec.progression[Math.floor(bar / spec.barsPerChord) % spec.progression.length];
    if (chord === undefined) throw new Error(`backing ${spec.id} has an empty progression`);
    return chord;
  };

  for (const [si, section] of spec.sections.entries()) {
    const endBar = spec.sections[si + 1]?.startBar ?? spec.bars;
    for (const [pi, part] of section.parts.entries()) {
      const base = { gain: part.gain, pan: 0, duck: 0, midi: 0, vel: 1 };
      const seedOf = (...rest: number[]) => hashSeed(spec.seed, si, pi, ...rest);
      const forEachHit = (
        steps: string,
        emit: (hit: Hit, bar: number, startSec: number, holdSec: number) => void,
      ) => {
        const hits = parseSteps(steps);
        const patternBars = steps.length / STEPS_PER_BAR;
        for (let bar = section.startBar; bar < endBar; bar++) {
          const patternBar = (bar - section.startBar) % patternBars;
          for (const hit of hits) {
            if (Math.floor(hit.step / STEPS_PER_BAR) !== patternBar) continue;
            const step = hit.step % STEPS_PER_BAR;
            emit(hit, bar, stepStart(bar, step), hit.lengthSteps * stepSec);
          }
        }
      };

      switch (part.kind) {
        case "drum":
          forEachHit(part.steps, (hit, bar, startSec, holdSec) => {
            notes.push({
              ...base,
              voice: part.voice,
              startSec,
              holdSec,
              pan: part.pan ?? 0,
              vel: hit.symbol === "o" ? 0.45 : 1,
              seed: seedOf(bar, hit.step),
            });
          });
          break;
        case "bass":
          forEachHit(part.steps, (hit, bar, startSec, holdSec) => {
            const root = fold(chordAt(bar).root, part.low);
            const offset = hit.symbol === "o" ? 12 : hit.symbol === "5" ? 7 : 0;
            notes.push({
              ...base,
              voice: part.voice,
              startSec,
              holdSec,
              midi: root + offset,
              duck: part.duck ?? 0,
              seed: seedOf(bar, hit.step),
            });
          });
          break;
        case "chords":
          forEachHit(part.steps, (hit, bar, startSec, holdSec) => {
            chordTones(chordAt(bar), part.low).forEach((midi, k) => {
              const strum = k * (part.strumSec ?? 0);
              notes.push({
                ...base,
                voice: part.voice,
                startSec: startSec + strum,
                holdSec: Math.max(stepSec * 0.5, holdSec - strum),
                midi,
                vel: hit.symbol === "o" ? 0.6 : 1,
                duck: part.duck ?? 0,
                seed: seedOf(bar, hit.step, k),
              });
            });
          });
          break;
        case "arp": {
          let arpStep = 0;
          forEachHit(part.steps, (hit, bar, startSec, holdSec) => {
            const tones = chordTones(chordAt(bar), part.low);
            const ladder = [...tones, ...tones.map((t) => t + 12)];
            notes.push({
              ...base,
              voice: part.voice,
              startSec,
              holdSec,
              midi: ladder[arpStep++ % ladder.length] ?? part.low,
              vel: 0.75 + 0.25 * mulberry32(seedOf(bar, hit.step))(),
              duck: part.duck ?? 0,
              seed: seedOf(bar, hit.step),
            });
          });
          break;
        }
        case "trapHats":
          for (let bar = section.startBar; bar < endBar; bar++) {
            const rand = mulberry32(seedOf(bar));
            for (let beat = 0; beat < spec.meter[0]; beat++) {
              const last = beat === spec.meter[0] - 1;
              const r = rand();
              const division = last
                ? r < 0.4
                  ? 2
                  : r < 0.7
                    ? 4
                    : r < 0.9
                      ? 6
                      : 8
                : r < 0.7
                  ? 2
                  : 4;
              for (let k = 0; k < division; k++) {
                const roll = division > 4;
                notes.push({
                  ...base,
                  voice: "hat",
                  startSec: (bar * spec.meter[0] + beat + k / division) * beatSec,
                  holdSec: beatSec / division,
                  vel: roll ? 0.4 + (0.45 * k) / division : k === 0 ? 0.9 : 0.55,
                  pan: 0.15,
                  seed: seedOf(bar, beat, k),
                });
              }
            }
          }
          break;
        case "roll": {
          const sectionBars = endBar - section.startBar;
          const total = sectionBars * barSec;
          const stopSec = endBar * barSec - beatSec;
          for (let bar = section.startBar; bar < endBar; bar++) {
            const position = (bar - section.startBar + 0.5) / sectionBars;
            const perBar = position < 0.375 ? 4 : position < 0.625 ? 8 : position < 0.875 ? 16 : 32;
            for (let k = 0; k < perBar; k++) {
              const startSec = (bar + k / perBar) * barSec;
              if (startSec >= stopSec) break;
              notes.push({
                ...base,
                voice: "snare",
                startSec,
                holdSec: barSec / perBar,
                vel: 0.25 + (0.75 * (startSec - section.startBar * barSec)) / total,
                seed: seedOf(bar, k),
              });
            }
          }
          break;
        }
        case "span":
          notes.push({
            ...base,
            voice: part.voice,
            startSec: section.startBar * barSec,
            holdSec: (endBar - section.startBar) * barSec,
            seed: seedOf(0),
          });
          break;
        case "once":
          notes.push({
            ...base,
            voice: part.voice,
            startSec: section.startBar * barSec,
            holdSec: stepSec,
            seed: seedOf(0),
          });
          break;
        default:
          assertNever(part);
      }
    }
  }
  return notes;
};

const assertNever = (part: never): never => {
  throw new Error(`unhandled part ${JSON.stringify(part)}`);
};

/** Sidechain duck amount in [0, 1] for each frame of the window: 1 right on the pump beat. */
const pumpCurve = (spec: BackingSpec, startFrame: number, frames: number): Float64Array | null => {
  if (spec.pumpBeats === null) return null;
  const sr = BACKING_SAMPLE_RATE;
  const periodSec = (spec.pumpBeats * 60) / spec.bpm;
  const attackSec = 0.004;
  const curve = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    const t = ((startFrame + i) / sr) % periodSec;
    curve[i] = t < attackSec ? t / attackSec : Math.exp(-(t - attackSec) / 0.08);
  }
  return curve;
};

const SOFT_KNEE = 0.7;

/** Transparent below the knee, then a tanh shoulder that never reaches 1. */
const softClip = (x: number): number => {
  const a = Math.abs(x);
  if (a <= SOFT_KNEE) return x;
  const shaped = SOFT_KNEE + (1 - SOFT_KNEE) * Math.tanh((a - SOFT_KNEE) / (1 - SOFT_KNEE));
  return x < 0 ? -shaped : shaped;
};

const FADE_FRAMES = 128;

const renderFrames = (spec: BackingSpec, startFrame: number, endFrame: number): PcmBuffer => {
  const sr = BACKING_SAMPLE_RATE;
  const frames = endFrame - startFrame;
  const busL = new Float64Array(frames);
  const busR = new Float64Array(frames);
  const pump = pumpCurve(spec, startFrame, frames);
  const ctx = { sampleRate: sr, bpm: spec.bpm };
  let scratchL = new Float64Array(sr);
  let scratchR = new Float64Array(sr);

  for (const note of arrange(spec)) {
    const voice = VOICES[note.voice];
    const noteStart = Math.round(note.startSec * sr);
    const holdFrames = Math.max(1, Math.round(note.holdSec * sr));
    const lengthFrames = holdFrames + Math.round(voice.tailSec * sr);
    if (noteStart >= endFrame || noteStart + lengthFrames <= startFrame) continue;
    if (scratchL.length < lengthFrames) {
      scratchL = new Float64Array(lengthFrames);
      scratchR = new Float64Array(lengthFrames);
    }
    voice.render(
      {
        midi: note.midi,
        vel: note.vel,
        holdFrames,
        lengthFrames,
        startSec: noteStart / sr,
        seed: note.seed,
      },
      ctx,
      scratchL,
      scratchR,
    );
    const right = voice.stereo ? scratchR : scratchL;
    const amp = note.gain * note.vel;
    const gainL = amp * (note.pan > 0 ? 1 - note.pan : 1);
    const gainR = amp * (note.pan < 0 ? 1 + note.pan : 1);
    const fade = Math.min(FADE_FRAMES, lengthFrames >> 2);
    const from = Math.max(0, startFrame - noteStart);
    const to = Math.min(lengthFrames, endFrame - noteStart);
    for (let i = from; i < to; i++) {
      const out = noteStart + i - startFrame;
      // Notes end at a fixed length; fading the last few frames keeps a truncated tail from clicking.
      const tail = i >= lengthFrames - fade ? (lengthFrames - i) / fade : 1;
      const duck = pump === null ? 1 : 1 - note.duck * (pump[out] ?? 0);
      const g = tail * duck;
      busL[out] = (busL[out] ?? 0) + (scratchL[i] ?? 0) * gainL * g;
      busR[out] = (busR[out] ?? 0) + (right[i] ?? 0) * gainR * g;
    }
  }

  const left = new Float32Array(frames);
  const rightOut = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    left[i] = softClip(busL[i] ?? 0);
    rightOut[i] = softClip(busR[i] ?? 0);
  }
  return { sampleRate: sr, channels: [left, rightOut] };
};

/** Same spec, same bytes: every note is rendered from its own seed with no shared state. */
export const renderBacking = (spec: BackingSpec): PcmBuffer =>
  renderFrames(spec, 0, barFrame(spec, spec.bars));

/** Bars [fromBar, fromBar + bars) clipped to the song; sample-identical to that slice of the full render. */
export const renderBackingPreview = (
  spec: BackingSpec,
  fromBar: number,
  bars: number,
): PcmBuffer => {
  if (!Number.isInteger(fromBar) || fromBar < 0 || fromBar >= spec.bars) {
    throw new RangeError(`preview start bar ${fromBar} outside 0..${spec.bars - 1}`);
  }
  if (!Number.isInteger(bars) || bars < 1) throw new RangeError(`preview bar count ${bars}`);
  return renderFrames(
    spec,
    barFrame(spec, fromBar),
    barFrame(spec, Math.min(spec.bars, fromBar + bars)),
  );
};
