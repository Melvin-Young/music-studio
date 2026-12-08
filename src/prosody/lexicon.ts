import { parsePronunciation } from "./phones.ts";
import type { CmuDict, Pronunciation, WordAnalysis } from "./types.ts";

const APOSTROPHES = /[\u2018\u2019\u02BC`\u00B4]/g;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu;

/** Lowercases, folds curly and modifier apostrophes to `'`, and trims surrounding punctuation. */
function normalizeWord(raw: string): string {
  return raw.normalize("NFC").toLowerCase().replace(APOSTROPHES, "'").replace(EDGE_PUNCTUATION, "");
}

/** CMUdict numbers alternates `(1)` in some releases and `(2)` in others; none go past `(9)`. */
const MAX_ALTERNATE = 9;

const entry = (dict: CmuDict, key: string): string | undefined =>
  Object.hasOwn(dict, key) ? dict[key] : undefined;

/** Every parseable pronunciation of an already-normalised word, primary first. */
function lookup(dict: CmuDict, word: string): Pronunciation[] {
  const primary = entry(dict, word);
  if (primary === undefined) return [];
  const raw = [primary];
  for (let n = 1; n <= MAX_ALTERNATE; n++) {
    const alternate = entry(dict, `${word}(${n})`);
    if (alternate !== undefined) raw.push(alternate);
  }
  return raw.map(parsePronunciation).filter((p): p is Pronunciation => p !== null);
}

/** Quotes around a word share the apostrophe character, so also try the word without them. */
function spellings(word: string): string[] {
  const unquotedStart = word.replace(/^'+/, "");
  return [
    ...new Set([word, unquotedStart, word.replace(/'+$/, ""), unquotedStart.replace(/'+$/, "")]),
  ];
}

export function analyzeWord(dict: CmuDict, raw: string): WordAnalysis {
  const word = normalizeWord(raw);
  for (const spelling of spellings(word)) {
    const pronunciations = lookup(dict, spelling);
    if (pronunciations.length > 0) return { kind: "known", word: spelling, pronunciations };
  }
  return { kind: "unknown", word, estimatedSyllables: estimateSyllables(word) };
}

/**
 * Syllable estimate for a word outside the dictionary, from its spelling:
 * 1. Count runs of a, e, i, o, u, and y (a word-initial y is a consonant).
 * 2. Drop one for a silent final e ("ville"), but keep a syllabic "-le" after a consonant ("table").
 * 3. Otherwise drop one for "-ed" not after t or d ("jumped"), or "-es" not after a sibilant
 *    spelling ("makes" but not "boxes").
 * 4. Add one for each vowelless run of two or more r's, a syllabic r ("brr", "skrrt").
 * 5. Any non-empty word, digits-only ones included, has at least one syllable.
 */
function estimateSyllables(word: string): number {
  const letters = word
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/^y/, "j");
  if (word === "") return 0;
  let count = letters.match(/[aeiouy]+/g)?.length ?? 0;
  if (count > 1) {
    if (/[^aeiouy]e$/.test(letters)) {
      if (!/[^aeiouyl]le$/.test(letters)) count--;
    } else if (/[^aeiouytd]ed$/.test(letters) || /[^aeiouyszxcgh]es$/.test(letters)) {
      count--;
    }
  }
  count += letters.match(/(?:^|[^aeiouy])r{2,}(?=[^aeiouy]|$)/g)?.length ?? 0;
  return Math.max(1, count);
}
