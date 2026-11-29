import { dictionary } from "cmu-pronouncing-dictionary";
import { beforeAll, describe, expect, it } from "vitest";
import baseline from "./fixtures/rhyme-baseline.json";
import { songWords } from "./fixtures/song-words.ts";
import { loadProsody } from "./load.ts";
import { vowelsNear } from "./phones.ts";
import { createProsody } from "./prosody.ts";
import type { Prosody, RhymeGroups, RhymeKind } from "./types.ts";
import { ABBREVIATIONS, FUNCTION_WORDS, isSuggestionWord } from "./vocabulary.ts";

const KINDS: RhymeKind[] = ["perfect", "slant", "multisyllabic", "assonance", "consonance"];
const EXAMPLES = ["me", "night", "fire", "heart", "radio", "morning"];

// Independent support check: inspect every dictionary variant, never the engine's index or
// filtering decisions. A weak-only match has no pair of stressed pronunciations supporting
// this kind of rhyme. Unstressed *trailing* syllables in fire/higher remain legitimate.
function forms(word: string) {
  return Array.from({ length: 10 }, (_, i) => dictionary[i ? `${word}(${i})` : word])
    .filter((raw): raw is string => raw !== undefined)
    .map((raw) => {
      const phones = raw.split(" ");
      const stressed = phones.some((p) => /[12]$/.test(p));
      let at = phones.findLastIndex((p) => p.endsWith("1"));
      if (at < 0) at = phones.findLastIndex((p) => p.endsWith("2"));
      const tail = phones.slice(at).map((p) => p.replace(/[012]$/, ""));
      const vowels = phones.filter((p) => /[012]$/.test(p)).map((p) => p.slice(0, -1));
      const after = phones.slice(at + 1);
      return {
        stressed,
        tail: tail.join(" "),
        vowel: tail[0] ?? "",
        rest: after
          .filter((p) => /[012]$/.test(p))
          .map((p) => p.slice(0, -1))
          .join(" "),
        onset: at > 0 && !/[012]$/.test(phones[at - 1] ?? "") ? phones[at - 1] : "",
        coda: after.filter((p) => !/[012]$/.test(p)).join(" "),
        vowels: vowels.slice(-2).join(" "),
        count: vowels.length,
      };
    })
    .filter((f) => f.stressed);
}

function supported(query: string, candidate: string, kind: RhymeKind): boolean {
  return forms(query).some((q) =>
    forms(candidate).some((c) => {
      switch (kind) {
        case "perfect":
          return q.tail === c.tail && q.onset !== c.onset;
        case "slant":
          return (
            (q.vowel === c.vowel && q.rest === c.rest && q.tail !== c.tail) ||
            (q.coda === c.coda && q.rest === c.rest && vowelsNear(q.vowel, c.vowel))
          );
        case "multisyllabic":
          return q.count >= 2 && c.count >= 2 && q.vowels === c.vowels;
        case "assonance":
          return q.vowels === c.vowels;
        case "consonance":
          return q.coda !== "" && q.coda === c.coda;
        default: {
          const unhandled: never = kind;
          throw new Error(`Unexpected rhyme kind: ${unhandled}`);
        }
      }
    }),
  );
}

function reasons(query: string, candidate: string, kind: RhymeKind): string[] {
  const failures: string[] = [];
  if (FUNCTION_WORDS.has(candidate)) failures.push("function-word");
  if (ABBREVIATIONS.has(candidate)) failures.push("abbreviation");
  if (!isSuggestionWord(candidate) && failures.length === 0) failures.push("unattested-word");
  if (!supported(query, candidate, kind)) failures.push("weak-only-rhyme");
  return failures;
}

function audit(results: Readonly<Record<string, RhymeGroups>>) {
  return KINDS.map((kind) => {
    let slots = 0;
    let junk = 0;
    let junkFirst = 0;
    let nonempty = 0;
    const failures: string[] = [];
    for (const query of songWords) {
      const group = results[query]?.[kind];
      if (group === undefined) throw new Error(`Missing ${query}/${kind}`);
      if (group.length) nonempty++;
      for (const [i, candidate] of group.slice(0, 8).entries()) {
        slots++;
        const why = reasons(query, candidate.word, kind);
        if (why.length === 0) continue;
        junk++;
        if (i === 0) junkFirst++;
        failures.push(`${query}/${candidate.word}: ${why.join(",")}`);
      }
    }
    return { kind, slots, junk, junkFirst, nonempty, rate: slots ? junk / slots : 0, failures };
  });
}

let prosody: Prosody;
let results: Record<string, RhymeGroups>;
beforeAll(async () => {
  prosody = await loadProsody();
  results = Object.fromEntries(
    songWords.map((word) => {
      const result = prosody.rhymes(word, { limit: 8 });
      if (result.kind !== "known") throw new Error(`Unknown fixture word: ${word}`);
      return [word, result.groups];
    }),
  );
}, 30_000);

describe("rung 3: fixed 200-word rhyme quality audit", () => {
  it("freezes 200 unique words and the pre-fix results for every word", () => {
    expect(songWords).toHaveLength(200);
    expect(new Set(songWords).size).toBe(200);
    expect(Object.keys(baseline.results)).toEqual(songWords);
    expect(baseline.revision).toBe("7acf7f8");
  });

  it("measures before and after, with at most 2% junk in EACH group", () => {
    const before = audit(baseline.results);
    const after = audit(results);
    console.info(
      "RHYME AUDIT",
      JSON.stringify({
        before: before.map(({ failures: _, ...counts }) => counts),
        after: after.map(({ failures: _, ...counts }) => counts),
      }),
    );
    for (const row of after) {
      expect(row.rate, `${row.kind}: ${row.failures.join("; ")}`).toBeLessThanOrEqual(0.02);
      if (row.kind === "perfect" || row.kind === "slant") expect(row.junkFirst).toBe(0);
      // Guard against meeting the rate by returning no suggestions. Keep at least 85% of
      // formerly occupied slots per kind (a query with no stressed form may legitimately empty).
      const old = before.find((r) => r.kind === row.kind);
      expect(row.slots).toBeGreaterThanOrEqual((old?.slots ?? 0) * 0.85);
    }
    expect(before.some((r) => r.rate > 0.02)).toBe(true);
  });

  it("prints the requested top eight before and after in every group", () => {
    for (const word of EXAMPLES) {
      for (const [label, data] of [
        ["before", baseline.results],
        ["after", results],
      ] as const) {
        console.info(`${word} ${label}`, JSON.stringify(data[word as keyof typeof data]));
      }
    }
  });

  it("rejects high-frequency junk regardless of its rank", () => {
    for (const word of ["the", "de", "kpmg", "pih", "to", "fbi", "inc", "xyzzy"]) {
      expect(isSuggestionWord(word), word).toBe(false);
    }
    for (const word of ["litty", "whitty", "chitty", "gonna", "yeah", "london", "escalator"]) {
      expect(isSuggestionWord(word), word).toBe(true);
    }
  });

  it("filters weak forms on both sides but preserves valid alternates and trailing syllables", () => {
    const engine = createProsody({
      me: "M IY1",
      sea: "S IY0",
      "sea(2)": "S IY1",
      tree: "T R IY0",
      "tree(2)": "T R IH1",
      key: "K IY1",
      bee: "B IY0",
    });
    const rhyme = engine.rhymes("me");
    if (rhyme.kind !== "known") throw new Error("missing me");
    expect(rhyme.groups.perfect.map((c) => c.word)).toEqual(expect.arrayContaining(["sea", "key"]));
    expect(rhyme.groups.perfect.map((c) => c.word)).not.toContain("tree");
    expect(
      Object.values(rhyme.groups)
        .flat()
        .map((c) => c.word),
    ).not.toContain("bee");
    const weak = engine.rhymes("bee");
    if (weak.kind !== "known") throw new Error("missing bee");
    expect(Object.values(weak.groups).flat()).toEqual([]);
    expect(engine.analyzeWord("bee")).toMatchObject({ kind: "known" });
    expect(prosody.analyzeLine("the kpmg skrrtville").tokens).toHaveLength(3);
    const multi = prosody.rhymes("elevator", { limit: 100 });
    if (multi.kind !== "known") throw new Error("missing elevator");
    expect(multi.groups.multisyllabic.map((c) => c.word)).toContain("escalator");
  });
});
