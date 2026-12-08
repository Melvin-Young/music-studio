import type { Tick } from "../domain/ids.ts";

/**
 * CMUdict shape: a lowercase word, or `word(n)` for its nth alternate pronunciation,
 * mapped to space-separated ARPAbet phones such as `F AY1 ER0`.
 */
export type CmuDict = Readonly<Record<string, string>>;

/**
 * Each word's position in a corpus frequency list, 0 for the most common. A word the list leaves
 * out has no rank, which is normal for names, slang, and rare spellings.
 */
export type WordRank = ReadonlyMap<string, number>;

export type Stress = "0" | "1" | "2";

export interface Pronunciation {
  /** ARPAbet phones as CMUdict writes them; vowels carry their stress digit. */
  readonly phones: readonly string[];
  readonly syllables: number;
  readonly stress: readonly Stress[];
}

/** A word missing from the dictionary is a normal result, never an error. */
export type WordAnalysis =
  | {
      readonly kind: "known";
      readonly word: string;
      /** CMUdict's primary pronunciation first, then its alternates. */
      readonly pronunciations: readonly Pronunciation[];
    }
  | { readonly kind: "unknown"; readonly word: string; readonly estimatedSyllables: number };

export type RhymeKind = "perfect" | "slant" | "multisyllabic" | "assonance" | "consonance";

export interface RhymeCandidate {
  readonly word: string;
  readonly syllables: number;
  /** Phonetic closeness in (0, 1]; only comparable within one group. */
  readonly score: number;
}

export type RhymeGroups = Readonly<Record<RhymeKind, readonly RhymeCandidate[]>>;

export type RhymeResult =
  | { readonly kind: "known"; readonly word: string; readonly groups: RhymeGroups }
  | { readonly kind: "unknown"; readonly word: string; readonly estimatedSyllables: number };

export interface RhymeOptions {
  /** Maximum candidates per group. Defaults to 30. */
  readonly limit?: number;
}

/** `?` marks a syllable of a word the dictionary does not know. */
export type StressMark = Stress | "?";

export interface LineToken {
  readonly token: string;
  readonly analysis: WordAnalysis;
}

export interface LineAnalysis {
  readonly tokens: readonly LineToken[];
  /** Spans every alternate pronunciation and every unknown-word estimate. */
  readonly syllables: { readonly min: number; readonly max: number };
  /** One StressMark per syllable of each token's primary pronunciation, no separators. */
  readonly stress: string;
}

export interface Meter {
  readonly bpm: number;
  readonly beatsPerBar: number;
}

export type DeliveryName = "even" | "pickup" | "syncopated" | "stretched";

export interface PlacedSyllable {
  /** Index into `LineAnalysis.tokens` of the word this syllable belongs to. */
  readonly tokenIndex: number;
  readonly stress: StressMark;
  /** Offset from the start of the first bar, on a 16th-note grid. */
  readonly startTick: Tick;
  readonly durationTicks: Tick;
}

/** One way the line could be sung; a possibility, not a verdict. */
export interface Delivery {
  readonly name: DeliveryName;
  readonly bars: 1 | 2;
  readonly syllables: readonly PlacedSyllable[];
}

export interface Prosody {
  analyzeWord(word: string): WordAnalysis;
  rhymes(word: string, opts?: RhymeOptions): RhymeResult;
  analyzeLine(text: string): LineAnalysis;
  deliveries(line: string, meter: Meter): Delivery[];
}
