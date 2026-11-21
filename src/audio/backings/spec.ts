import type { BackingId } from "../../domain/ids.ts";
import type { VoiceName } from "./voices.ts";

export type Genre = "melodic-dubstep" | "trap" | "lofi-hip-hop" | "house-pop" | "acoustic-ballad";

export type ChordQuality = "maj" | "min" | "maj7" | "min7" | "sus2" | "add9";

export const CHORD_INTERVALS: Record<ChordQuality, readonly number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  sus2: [0, 2, 7],
  add9: [0, 4, 7, 14],
};

export interface Chord {
  /** Pitch class, 0 = C. */
  root: number;
  quality: ChordQuality;
}

/**
 * Step patterns are 16 steps per bar and may span several bars (length a multiple of 16).
 * `x` hits, `o` is a soft hit (drums) or the octave above the root (bass), `5` is the fifth (bass),
 * `-` sustains the previous hit, `.` rests.
 */
export type Steps = string;

/** One instrument line. Melodic parts fold chord tones into the octave starting at `low` (MIDI). */
export type PartSpec =
  | { kind: "drum"; voice: VoiceName; steps: Steps; gain: number; pan?: number }
  | { kind: "bass"; voice: VoiceName; steps: Steps; low: number; gain: number; duck?: number }
  | {
      kind: "chords";
      voice: VoiceName;
      steps: Steps;
      low: number;
      gain: number;
      strumSec?: number;
      duck?: number;
    }
  | { kind: "arp"; voice: VoiceName; steps: Steps; low: number; gain: number; duck?: number }
  /** Seeded 8th/16th hats with triplet rolls on the last beat. */
  | { kind: "trapHats"; gain: number }
  /** Snare roll that accelerates across the section and drops out for its final beat. */
  | { kind: "roll"; gain: number }
  /** One note held for the whole section (risers, vinyl beds). */
  | { kind: "span"; voice: VoiceName; gain: number }
  /** One hit on the section's first downbeat. */
  | { kind: "once"; voice: VoiceName; gain: number };

export interface Section {
  label: string;
  startBar: number;
  parts: readonly PartSpec[];
}

export interface BackingSpec {
  id: BackingId;
  title: string;
  genre: Genre;
  bpm: number;
  /** [beats per bar, beat unit]; every catalog entry is in quarter-note time. */
  meter: readonly [number, number];
  bars: number;
  sections: readonly Section[];
  /** Bar to audition from: the drop or hook. */
  hookBar: number;
  seed: number;
  progression: readonly Chord[];
  barsPerChord: number;
  /** Fraction of a 16th that off-beat 16ths are delayed by. */
  swing: number;
  /** Sidechain pump period in beats; parts opt in with `duck`. Null disables pumping. */
  pumpBeats: number | null;
}
