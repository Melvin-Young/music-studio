import { analyzeWord } from "./lexicon.ts";
import { buildRhymeIndex, findRhymes, type RhymeIndex } from "./rhymes.ts";
import { deliveries, type Syllable } from "./rhythm.ts";
import type {
  CmuDict,
  LineAnalysis,
  LineToken,
  Prosody,
  StressMark,
  WordAnalysis,
  WordRank,
} from "./types.ts";

/** Whitespace, hyphens, en and em dashes, and slashes all separate sung words. */
const TOKEN_SEPARATORS = /[\s\u2013\u2014/-]+/;

/** Stress of the primary pronunciation, or one `?` per estimated syllable. */
function stressMarks(analysis: WordAnalysis): StressMark[] {
  switch (analysis.kind) {
    case "known":
      return [...(analysis.pronunciations[0]?.stress ?? [])];
    case "unknown":
      return Array.from({ length: analysis.estimatedSyllables }, () => "?");
    default: {
      const unhandled: never = analysis;
      return unhandled;
    }
  }
}

function syllableRange(analysis: WordAnalysis): { min: number; max: number } {
  switch (analysis.kind) {
    case "known": {
      const counts = analysis.pronunciations.map((p) => p.syllables);
      return { min: Math.min(...counts), max: Math.max(...counts) };
    }
    case "unknown":
      return { min: analysis.estimatedSyllables, max: analysis.estimatedSyllables };
    default: {
      const unhandled: never = analysis;
      return unhandled;
    }
  }
}

/**
 * The prosody engine over a CMUdict-shaped dictionary. Word and line analysis read the dictionary
 * directly; the rhyme indexes are built on the first `rhymes` call and reused after. `wordRank`
 * orders rhymes of equal phonetic quality by how common they are; without it they fall back to
 * word-family size.
 */
export function createProsody(dict: CmuDict, wordRank: WordRank = new Map()): Prosody {
  let rhymeIndex: RhymeIndex | undefined;

  const analyzeLine = (text: string): LineAnalysis => {
    const tokens: LineToken[] = text
      .split(TOKEN_SEPARATORS)
      .map((token) => ({ token, analysis: analyzeWord(dict, token) }))
      .filter(({ analysis }) => analysis.word !== "");
    let min = 0;
    let max = 0;
    for (const { analysis } of tokens) {
      const range = syllableRange(analysis);
      min += range.min;
      max += range.max;
    }
    const stress = tokens.flatMap(({ analysis }) => stressMarks(analysis)).join("");
    return { tokens, syllables: { min, max }, stress };
  };

  return {
    analyzeWord: (word) => analyzeWord(dict, word),
    rhymes(word, opts) {
      const analysis = analyzeWord(dict, word);
      if (analysis.kind === "unknown") return analysis;
      rhymeIndex ??= buildRhymeIndex(dict, wordRank);
      const groups = findRhymes(rhymeIndex, analysis.word, analysis.pronunciations, opts);
      return { kind: "known", word: analysis.word, groups };
    },
    analyzeLine,
    deliveries(line, meter) {
      const syllables: Syllable[] = analyzeLine(line).tokens.flatMap(({ analysis }, tokenIndex) =>
        stressMarks(analysis).map((stress) => ({ tokenIndex, stress })),
      );
      return deliveries(syllables, meter);
    },
  };
}
