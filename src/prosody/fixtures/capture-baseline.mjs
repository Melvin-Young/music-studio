/** Replays the original rhyme engine from Git without changing the checkout or using a network. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { dictionary } from "cmu-pronouncing-dictionary";
import { songWords } from "./song-words.ts";

const revision = "7acf7f8";
const temp = mkdtempSync(join(tmpdir(), "rhyme-baseline-"));
try {
  for (const name of ["rhymes.ts", "phones.ts", "types.ts"]) {
    const source = execFileSync("git", ["show", `${revision}:src/prosody/${name}`]);
    writeFileSync(join(temp, name), source);
  }
  const { buildRhymeIndex, findRhymes } = await import(pathToFileURL(join(temp, "rhymes.ts")));
  const { parsePronunciation } = await import(pathToFileURL(join(temp, "phones.ts")));
  const rank = new Map(
    readFileSync(new URL("../data/word-rank.txt", import.meta.url), "utf8")
      .trim()
      .split("\n")
      .map((word, i) => [word, i]),
  );
  const index = buildRhymeIndex(dictionary, rank);
  const results = Object.fromEntries(
    songWords.map((word) => {
      const pronunciations = Array.from(
        { length: 10 },
        (_, i) => dictionary[i ? `${word}(${i})` : word],
      )
        .filter((raw) => raw !== undefined)
        .map(parsePronunciation)
        .filter(Boolean);
      if (!pronunciations.length) throw new Error(`Unknown fixture word: ${word}`);
      return [word, findRhymes(index, word, pronunciations, { limit: 8 })];
    }),
  );
  writeFileSync(
    new URL("rhyme-baseline.json", import.meta.url),
    `${JSON.stringify({ revision, results }, null, 2)}\n`,
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
