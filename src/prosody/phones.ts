import type { Pronunciation, Stress } from "./types.ts";

const VOWELS: Readonly<Record<string, true>> = {
  AA: true,
  AE: true,
  AH: true,
  AO: true,
  AW: true,
  AY: true,
  EH: true,
  ER: true,
  EY: true,
  IH: true,
  IY: true,
  OW: true,
  OY: true,
  UH: true,
  UW: true,
};

type Manner = "stop" | "fricative" | "affricate" | "nasal" | "liquid" | "glide";

const CONSONANT_MANNER: Readonly<Record<string, Manner>> = {
  P: "stop",
  B: "stop",
  T: "stop",
  D: "stop",
  K: "stop",
  G: "stop",
  F: "fricative",
  V: "fricative",
  TH: "fricative",
  DH: "fricative",
  S: "fricative",
  Z: "fricative",
  SH: "fricative",
  ZH: "fricative",
  HH: "fricative",
  CH: "affricate",
  JH: "affricate",
  M: "nasal",
  N: "nasal",
  NG: "nasal",
  L: "liquid",
  R: "liquid",
  W: "glide",
  Y: "glide",
};

const pairKey = (a: string, b: string): string => (a < b ? `${a} ${b}` : `${b} ${a}`);

const VOICING_PAIRS: ReadonlySet<string> = new Set(
  [
    ["P", "B"],
    ["T", "D"],
    ["K", "G"],
    ["F", "V"],
    ["TH", "DH"],
    ["S", "Z"],
    ["SH", "ZH"],
    ["CH", "JH"],
  ].map(([a, b]) => pairKey(a as string, b as string)),
);

/** Neighbours in the vowel space, plus each diphthong and the vowel it starts from. */
const NEAR_VOWELS: ReadonlySet<string> = new Set(
  [
    ["IY", "IH"],
    ["IH", "EH"],
    ["EY", "EH"],
    ["EH", "AE"],
    ["AE", "AA"],
    ["AA", "AH"],
    ["AA", "AO"],
    ["AO", "OW"],
    ["OW", "UW"],
    ["UW", "UH"],
    ["UH", "AH"],
    ["AH", "ER"],
    ["AY", "AA"],
    ["AW", "AA"],
    ["OY", "AO"],
  ].map(([a, b]) => pairKey(a as string, b as string)),
);

/** A CMUdict pronunciation string parsed into phones; null when it holds an unknown symbol. */
export function parsePronunciation(arpabet: string): Pronunciation | null {
  const phones = arpabet.trim().split(/\s+/);
  const stress: Stress[] = [];
  for (const phone of phones) {
    const last = phone.at(-1);
    if (last === "0" || last === "1" || last === "2") {
      if (VOWELS[phone.slice(0, -1)] !== true) return null;
      stress.push(last);
    } else if (CONSONANT_MANNER[phone] === undefined) {
      return null;
    }
  }
  if (stress.length === 0) return null;
  return { phones, syllables: stress.length, stress };
}

export const isVowel = (phone: string): boolean => {
  const last = phone.at(-1);
  return last === "0" || last === "1" || last === "2";
};

export const stripStress = (phone: string): string => (isVowel(phone) ? phone.slice(0, -1) : phone);

export const vowelsNear = (a: string, b: string): boolean => NEAR_VOWELS.has(pairKey(a, b));

/** 1 for identical, 0.8 for a voicing pair (T/D), 0.5 for the same manner (M/N), else 0. */
export function consonantSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (VOICING_PAIRS.has(pairKey(a, b))) return 0.8;
  const manner = CONSONANT_MANNER[a];
  return manner !== undefined && manner === CONSONANT_MANNER[b] ? 0.5 : 0;
}

/**
 * Similarity in [0, 1] of two consonant sequences: one minus their edit distance over the longer
 * length, where substituting costs one minus consonantSimilarity.
 */
export function clusterSimilarity(a: readonly string[], b: readonly string[]): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitute =
        (previous[j - 1] as number) +
        1 -
        consonantSimilarity(a[i - 1] as string, b[j - 1] as string);
      current.push(
        Math.min((previous[j] as number) + 1, (current[j - 1] as number) + 1, substitute),
      );
    }
    previous = current;
  }
  return 1 - (previous[b.length] as number) / longest;
}
