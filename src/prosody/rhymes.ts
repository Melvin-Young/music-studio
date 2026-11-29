import {
  clusterSimilarity,
  isVowel,
  parsePronunciation,
  stripStress,
  vowelsNear,
} from "./phones.ts";
import type {
  CmuDict,
  Pronunciation,
  RhymeCandidate,
  RhymeGroups,
  RhymeKind,
  RhymeOptions,
  WordRank,
} from "./types.ts";
import { isSuggestionWord } from "./vocabulary.ts";

/** One pronunciation of one word, reduced to the parts every rhyme kind compares. */
interface RhymeForm {
  readonly word: string;
  readonly syllables: number;
  /** Vowels without stress digits, in order. */
  readonly vowels: readonly string[];
  readonly stress: readonly string[];
  /** Phones without stress digits from the rhyming vowel to the end. */
  readonly tail: string;
  /** The last primary-stressed vowel; failing that the last secondary, failing that the last vowel. */
  readonly rhymeVowel: string;
  /** Vowels after the rhyming vowel. */
  readonly restVowels: string;
  /** Consonant before the rhyming vowel, or "" when it starts the word or follows a vowel. */
  readonly onset: string;
  /** Consonants after the rhyming vowel. */
  readonly coda: readonly string[];
  /** Consonants after the last vowel. */
  readonly finalCluster: readonly string[];
  /** The last two vowels, or the only vowel of a one-syllable word, tagged with the count. */
  readonly vowelSequence: string;
}

function rhymeForm(word: string, pron: Pronunciation): RhymeForm {
  const { phones, stress } = pron;
  let rhymeAt = phones.findLastIndex((p) => p.endsWith("1"));
  if (rhymeAt < 0) rhymeAt = phones.findLastIndex((p) => p.endsWith("2"));
  if (rhymeAt < 0) rhymeAt = phones.findLastIndex(isVowel);

  const after = phones.slice(rhymeAt + 1);
  const vowels = phones.filter(isVowel).map(stripStress);
  const before = rhymeAt > 0 ? (phones[rhymeAt - 1] as string) : "";
  const lastVowels = vowels.slice(-2);
  return {
    word,
    syllables: pron.syllables,
    vowels,
    stress,
    tail: phones.slice(rhymeAt).map(stripStress).join(" "),
    rhymeVowel: stripStress(phones[rhymeAt] as string),
    restVowels: after.filter(isVowel).map(stripStress).join(" "),
    onset: isVowel(before) ? "" : before,
    coda: after.filter((p) => !isVowel(p)),
    finalCluster: phones.slice(phones.findLastIndex(isVowel) + 1),
    vowelSequence: `${lastVowels.length}:${lastVowels.join(" ")}`,
  };
}

export interface RhymeIndex {
  readonly byTail: ReadonlyMap<string, readonly RhymeForm[]>;
  readonly byRhymeVowels: ReadonlyMap<string, readonly RhymeForm[]>;
  readonly byVowelSequence: ReadonlyMap<string, readonly RhymeForm[]>;
  readonly byCoda: ReadonlyMap<string, readonly RhymeForm[]>;
  readonly familySize: ReadonlyMap<string, number>;
  readonly rank: WordRank;
}

const rhymeVowelsKey = (f: RhymeForm): string => `${f.rhymeVowel}|${f.restVowels}`;

const SUFFIXES = [
  "s",
  "es",
  "ed",
  "d",
  "ing",
  "er",
  "ers",
  "est",
  "ly",
  "y",
  "ness",
  "ful",
  "less",
];

/**
 * Family size is the fallback popularity signal for words the rank list leaves out: how many plain
 * words share a word's stem once a common suffix is removed. Everyday words have many inflected
 * relatives ("tire", "tires", "tired", "tiring"); surnames, acronyms, and letter names have few.
 */
function familySizes(words: readonly string[]): Map<string, number> {
  const plain = new Set(words.filter((w) => /^[a-z]+$/.test(w)));
  const stemsOf = (word: string): string[] => {
    const stems = [word];
    for (const suffix of SUFFIXES) {
      if (!word.endsWith(suffix) || word.length - suffix.length < 3) continue;
      const rest = word.slice(0, -suffix.length);
      const undoubled = rest.at(-1) === rest.at(-2) ? rest.slice(0, -1) : rest;
      for (const stem of [rest, `${rest}e`, undoubled]) if (plain.has(stem)) stems.push(stem);
    }
    return stems;
  };
  const members = new Map<string, number>();
  for (const word of plain) {
    for (const stem of new Set(stemsOf(word))) members.set(stem, (members.get(stem) ?? 0) + 1);
  }
  const sizes = new Map<string, number>();
  for (const word of plain) {
    sizes.set(word, Math.max(...stemsOf(word).map((stem) => members.get(stem) ?? 0)));
  }
  return sizes;
}

export function buildRhymeIndex(dict: CmuDict, rank: WordRank): RhymeIndex {
  const byTail = new Map<string, RhymeForm[]>();
  const byRhymeVowels = new Map<string, RhymeForm[]>();
  const byVowelSequence = new Map<string, RhymeForm[]>();
  const byCoda = new Map<string, RhymeForm[]>();
  const add = (map: Map<string, RhymeForm[]>, key: string, form: RhymeForm): void => {
    const bucket = map.get(key);
    if (bucket === undefined) map.set(key, [form]);
    else bucket.push(form);
  };
  const words: string[] = [];
  for (const key of Object.keys(dict)) {
    const pron = parsePronunciation(dict[key] as string);
    if (pron === null) continue;
    const word = key.replace(/\(\d+\)$/, "");
    // CMUdict is a pronunciation inventory, not an editorial vocabulary. Keep weak forms
    // available to line analysis, but never let an all-unstressed variant supply a rhyme.
    if (!isSuggestionWord(word) || !pron.stress.some((s) => s !== "0")) continue;
    if (word === key) words.push(word);
    const form = rhymeForm(word, pron);
    add(byTail, form.tail, form);
    add(byRhymeVowels, rhymeVowelsKey(form), form);
    add(byVowelSequence, form.vowelSequence, form);
    add(byCoda, form.coda.join(" "), form);
  }
  return {
    byTail,
    byRhymeVowels,
    byVowelSequence,
    byCoda,
    familySize: familySizes(words),
    rank,
  };
}

type Scored = Map<string, { readonly form: RhymeForm; score: number }>;

function offer(scored: Scored, form: RhymeForm, score: number): void {
  const existing = scored.get(form.word);
  if (existing === undefined) scored.set(form.word, { form, score });
  else if (score > existing.score) existing.score = score;
}

/**
 * Perfect: identical phones from the last primary-stressed vowel to the end, with a different
 * consonant (or none) before that vowel. "fire" / "higher", not "fire" / "afire".
 * Ranked toward candidates within one syllable of the query's count: a single extra syllable is
 * an easy pickup to sing ("love" / "above", "heart" / "apart"), more starts to strain the line.
 */
function perfect(q: RhymeForm, index: RhymeIndex, scored: Scored): void {
  for (const c of index.byTail.get(q.tail) ?? []) {
    if (c.onset === q.onset) continue;
    const extra = Math.max(0, Math.abs(c.syllables - q.syllables) - 1);
    offer(scored, c, 1 - 0.1 * Math.min(3, extra));
  }
}

/**
 * Slant: the same final stressed vowel (and the same vowels after it) with a differing coda,
 * "heart" / "hard"; or the same coda after a neighbouring vowel, "heart" / "port".
 */
function slant(q: RhymeForm, index: RhymeIndex, scored: Scored): void {
  for (const c of index.byRhymeVowels.get(rhymeVowelsKey(q)) ?? []) {
    if (c.tail === q.tail) continue;
    offer(scored, c, 0.5 + 0.45 * clusterSimilarity(q.coda, c.coda));
  }
  for (const c of index.byCoda.get(q.coda.join(" ")) ?? []) {
    if (c.restVowels !== q.restVowels || !vowelsNear(q.rhymeVowel, c.rhymeVowel)) continue;
    offer(scored, c, 0.7);
  }
}

/**
 * Multisyllabic: the last two or more vowels match, ignoring stress, scored by how many trailing
 * vowels match and how alike the final consonant clusters are. "elevator" / "escalator".
 */
function multisyllabic(q: RhymeForm, index: RhymeIndex, scored: Scored): void {
  if (q.vowels.length < 2) return;
  for (const c of index.byVowelSequence.get(q.vowelSequence) ?? []) {
    let matched = 0;
    while (
      matched < q.vowels.length &&
      matched < c.vowels.length &&
      q.vowels[q.vowels.length - 1 - matched] === c.vowels[c.vowels.length - 1 - matched]
    ) {
      matched++;
    }
    const vowelShare = matched / q.vowels.length;
    offer(scored, c, 0.7 * vowelShare + 0.3 * clusterSimilarity(q.finalCluster, c.finalCluster));
  }
}

/**
 * Assonance: the same vowel sequence over the last two syllables (the only syllable of a
 * one-syllable word), consonants aside. Ranked toward a matching stress pattern.
 */
function assonance(q: RhymeForm, index: RhymeIndex, scored: Scored): void {
  const qStress = q.stress.slice(-2).join("");
  for (const c of index.byVowelSequence.get(q.vowelSequence) ?? []) {
    offer(scored, c, c.stress.slice(-2).join("") === qStress ? 1 : 0.8);
  }
}

/**
 * Consonance: the same consonants, in order, after the last stressed vowel. Ranked toward a
 * different vowel, since a shared vowel makes it nearly a perfect rhyme.
 */
function consonance(q: RhymeForm, index: RhymeIndex, scored: Scored): void {
  if (q.coda.length === 0) return;
  for (const c of index.byCoda.get(q.coda.join(" ")) ?? []) {
    offer(scored, c, c.rhymeVowel === q.rhymeVowel ? 0.8 : 1);
  }
}

const FINDERS: Readonly<
  Record<RhymeKind, (q: RhymeForm, index: RhymeIndex, scored: Scored) => void>
> = { perfect, slant, multisyllabic, assonance, consonance };

/**
 * Phonetic quality decides first, popularity second. Scores round to the nearest tenth to form
 * buckets, and matches inside one bucket compete on how common they are. A tenth is the smallest
 * step the finders mean as a real difference: two syllables of mismatch in a perfect rhyme, one
 * fewer matching vowel in a multisyllabic one, a shared vowel in consonance. Finer differences
 * give way to frequency.
 * Within a bucket:
 * 1. Words in the rank list, most common first, so "pretty" and "pity" lead "whitty" for "city".
 * 2. Unranked words by exact score, then plain lowercase spellings before ones with an apostrophe,
 *    before ones with digits, dots, or hyphens; then larger word families; then shorter
 *    spellings; then alphabetical.
 * Vocabulary and weak-form filtering happens when the index is built; rarity alone never
 * excludes an attested word. Phonetic buckets still outrank frequency, including multi rhymes.
 */
function ranked(
  scored: Scored,
  index: RhymeIndex,
  exclude: ReadonlySet<string>,
  limit: number,
): RhymeCandidate[] {
  const oddness = (word: string): number =>
    /^[a-z]+$/.test(word) ? 0 : /^[a-z']+$/.test(word) ? 1 : 2;
  return [...scored.values()]
    .filter(({ form }) => !exclude.has(form.word))
    .map(({ form, score }) => {
      // Whole thousandths, so a score such as 0.65 never lands a float step off a bucket edge.
      const milli = Math.round(score * 1000);
      return {
        form,
        milli,
        bucket: Math.round(milli / 100),
        rank: index.rank.get(form.word) ?? Number.MAX_SAFE_INTEGER,
        oddness: oddness(form.word),
        family: index.familySize.get(form.word) ?? 0,
      };
    })
    .sort(
      (a, b) =>
        b.bucket - a.bucket ||
        a.rank - b.rank ||
        b.milli - a.milli ||
        a.oddness - b.oddness ||
        b.family - a.family ||
        a.form.word.length - b.form.word.length ||
        (a.form.word < b.form.word ? -1 : a.form.word > b.form.word ? 1 : 0),
    )
    .slice(0, limit)
    .map(({ form, milli }) => ({
      word: form.word,
      syllables: form.syllables,
      score: milli / 1000,
    }));
}

const DEFAULT_LIMIT = 30;

/**
 * Rhymes for every pronunciation of `word`, merged per kind. The word and its alternates never
 * appear. Perfect rhymes are left out of slant, assonance, and consonance, which would otherwise
 * repeat them.
 */
export function findRhymes(
  index: RhymeIndex,
  word: string,
  pronunciations: readonly Pronunciation[],
  opts: RhymeOptions = {},
): RhymeGroups {
  const limit = opts.limit ?? DEFAULT_LIMIT;
  const queries = pronunciations
    .filter((p) => p.stress.some((s) => s !== "0"))
    .map((p) => rhymeForm(word, p));
  const collect = (kind: RhymeKind): Scored => {
    const scored: Scored = new Map();
    for (const q of queries) FINDERS[kind](q, index, scored);
    return scored;
  };
  const perfectScored = collect("perfect");
  const self = new Set([word]);
  const selfAndPerfect = new Set([word, ...perfectScored.keys()]);
  return {
    perfect: ranked(perfectScored, index, self, limit),
    slant: ranked(collect("slant"), index, selfAndPerfect, limit),
    multisyllabic: ranked(collect("multisyllabic"), index, self, limit),
    assonance: ranked(collect("assonance"), index, selfAndPerfect, limit),
    consonance: ranked(collect("consonance"), index, selfAndPerfect, limit),
  };
}
