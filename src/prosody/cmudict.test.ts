import { beforeAll, describe, expect, it } from "vitest";
import { loadProsody } from "./load.ts";
import { expectPlayable } from "./testing.ts";
import type { Prosody, RhymeKind } from "./types.ts";

let prosody: Prosody;

beforeAll(async () => {
  prosody = await loadProsody();
}, 30_000);

function group(word: string, kind: RhymeKind): string[] {
  const result = prosody.rhymes(word);
  if (result.kind !== "known") throw new Error(`expected ${word} in CMUdict`);
  return result.groups[kind].map((c) => c.word);
}

describe("prosody over the real CMUdict", () => {
  it("builds its rhyme indexes and answers queries within budget", () => {
    const buildStart = performance.now();
    prosody.rhymes("fire");
    const buildMs = performance.now() - buildStart;
    const queryMs = ["heart", "elevator", "beautiful", "money", "night", "love", "strength"]
      .map((word) => {
        const start = performance.now();
        prosody.rhymes(word);
        return performance.now() - start;
      })
      .sort((a, b) => a - b);
    const medianMs = queryMs[Math.floor(queryMs.length / 2)] as number;
    console.info(
      `prosody: first rhymes() incl. index build ${buildMs.toFixed(0)} ms; ` +
        `query median ${medianMs.toFixed(1)} ms, max ${(queryMs.at(-1) as number).toFixed(1)} ms`,
    );
    expect(buildMs).toBeLessThan(1500);
    expect(medianMs).toBeLessThan(30);
  });

  it("rhymes fire perfectly with higher and tire", () => {
    expect(group("fire", "perfect")).toEqual(expect.arrayContaining(["higher", "tire"]));
  });

  it("slant-rhymes heart with hard and card", () => {
    expect(group("heart", "slant")).toEqual(expect.arrayContaining(["hard", "card"]));
  });

  it.each([
    ["city", 5, ["pretty", "pity"]],
    ["heart", 5, ["part", "start"]],
    ["love", 3, ["dove", "shove"]],
    ["fire", 5, ["higher"]],
  ])("puts everyday perfect rhymes for %s in its top %i", (word, top, expected) => {
    expect(group(word, "perfect").slice(0, top)).toEqual(expect.arrayContaining(expected));
  });

  it("still offers rare perfect rhymes, after the common ones", () => {
    const result = prosody.rhymes("city", { limit: 1000 });
    if (result.kind !== "known") throw new Error("expected city in CMUdict");
    const city = result.groups.perfect.map((c) => c.word);
    expect(city).toEqual(expect.arrayContaining(["whitty", "litty", "chitty"]));
    expect(city.indexOf("gritty")).toBeLessThan(city.indexOf("whitty"));
  });

  it("finds escalator as a multisyllabic rhyme for elevator", () => {
    expect(group("elevator", "multisyllabic")).toContain("escalator");
  });

  it("reads beautiful as three syllables stressed 1-0-0", () => {
    expect(prosody.analyzeWord("beautiful")).toMatchObject({
      kind: "known",
      pronunciations: [{ syllables: 3, stress: ["1", "0", "0"] }],
    });
  });

  it("calls an invented word unknown with a plausible syllable estimate", () => {
    const analysis = prosody.analyzeWord("skrrtville");
    expect(analysis.kind).toBe("unknown");
    if (analysis.kind !== "unknown") return;
    expect(analysis.estimatedSyllables).toBeGreaterThanOrEqual(2);
    expect(analysis.estimatedSyllables).toBeLessThanOrEqual(3);
  });

  it("offers at least three playable deliveries for an eight-syllable line", () => {
    const line = "set the night on fire tonight";
    expect(prosody.analyzeLine(line).stress).toHaveLength(8);
    const candidates = prosody.deliveries(line, { bpm: 96, beatsPerBar: 4 });
    expect(candidates.length).toBeGreaterThanOrEqual(3);
    for (const delivery of candidates) expectPlayable(delivery, 8, 4);
  });
});
