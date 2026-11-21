import { createProsody } from "./prosody.ts";
import type { Prosody, WordRank } from "./types.ts";

/** One word per line, most frequent first; see NOTICE.md for its source and filtering. */
function parseWordRank(text: string): WordRank {
  const rank = new Map<string, number>();
  for (const line of text.split("\n")) {
    const word = line.trim();
    if (word !== "" && !rank.has(word)) rank.set(word, rank.size);
  }
  return rank;
}

/**
 * The prosody engine over the real data. Both files are imported dynamically so neither reaches
 * the main bundle; the worker build inlines them into the worker, which loads on first use.
 */
export async function loadProsody(): Promise<Prosody> {
  const [{ dictionary }, { default: rankText }] = await Promise.all([
    import("cmu-pronouncing-dictionary"),
    import("./data/word-rank.txt?raw"),
  ]);
  return createProsody(dictionary, parseWordRank(rankText));
}
