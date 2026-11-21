import { describe, expect, it } from "vitest";
import { PPQ } from "../domain/ids.ts";
import { createProsody } from "./prosody.ts";
import { expectPlayable } from "./testing.ts";
import type { CmuDict, RhymeGroups, RhymeResult } from "./types.ts";

const FIXTURE: CmuDict = {
  fire: "F AY1 ER0",
  "fire(2)": "F AY1 R",
  higher: "HH AY1 ER0",
  tire: "T AY1 ER0",
  tires: "T AY1 ER0 Z",
  tired: "T AY1 ER0 D",
  byer: "B AY1 ER0",
  "fly-er": "F L AY1 ER0",
  afire: "AH0 F AY1 ER0",
  heart: "HH AA1 R T",
  part: "P AA1 R T",
  hard: "HH AA1 R D",
  port: "P AO1 R T",
  car: "K AA1 R",
  elevator: "EH1 L AH0 V EY2 T ER0",
  escalator: "EH1 S K AH0 L EY2 T ER0",
  later: "L EY1 T ER0",
  beautiful: "B Y UW1 T AH0 F AH0 L",
  "don't": "D OW1 N T",
  "don't(2)": "D OW1 N",
  "'cause": "K AH0 Z",
  the: "DH AH0",
  "the(2)": "DH AH1",
  "the(3)": "DH IY0",
  set: "S EH1 T",
  night: "N AY1 T",
  on: "AA1 N",
  tonight: "T AH0 N AY1 T",
  broken: "B R OW1 K AH0 N ?",
};

const prosody = createProsody(FIXTURE);

function groupsOf(result: RhymeResult): RhymeGroups {
  if (result.kind !== "known") throw new Error(`expected ${result.word} to be known`);
  return result.groups;
}

const words = (list: readonly { word: string }[]): string[] => list.map((c) => c.word);

describe("analyzeWord", () => {
  it.each([
    ["Don’t", "don't"],
    ["FIRE!", "fire"],
    ["“heart,”", "heart"],
    ["'Cause", "'cause"],
    ["'fire'", "fire"],
  ])("finds %s as %s after normalising case, apostrophes, and punctuation", (raw, word) => {
    expect(prosody.analyzeWord(raw)).toMatchObject({ kind: "known", word });
  });

  it("returns every alternate pronunciation with syllables and stress, primary first", () => {
    expect(prosody.analyzeWord("fire")).toEqual({
      kind: "known",
      word: "fire",
      pronunciations: [
        { phones: ["F", "AY1", "ER0"], syllables: 2, stress: ["1", "0"] },
        { phones: ["F", "AY1", "R"], syllables: 1, stress: ["1"] },
      ],
    });
  });

  it.each([
    ["skrrtville", 2],
    ["brr", 1],
    ["glimmerous", 3],
    ["jumped", 1],
    ["wanted", 2],
    ["table", 2],
    ["makes", 1],
    ["boxes", 2],
    ["yesterday", 3],
  ])("estimates %s at %i syllables when the dictionary lacks it", (word, estimatedSyllables) => {
    expect(prosody.analyzeWord(word)).toEqual({ kind: "unknown", word, estimatedSyllables });
  });

  it("treats Object prototype names as ordinary missing words", () => {
    expect(prosody.analyzeWord("constructor")).toMatchObject({ kind: "unknown" });
    expect(prosody.analyzeWord("__proto__")).toMatchObject({ kind: "unknown" });
  });

  it("skips dictionary entries with phones it cannot parse", () => {
    expect(prosody.analyzeWord("broken")).toMatchObject({ kind: "unknown" });
  });
});

describe("rhymes", () => {
  it("finds perfect rhymes with a different onset and leaves out the word itself", () => {
    const perfect = words(groupsOf(prosody.rhymes("fire")).perfect);
    expect(perfect).toEqual(expect.arrayContaining(["higher", "tire", "byer"]));
    expect(perfect).not.toContain("afire");
    expect(perfect).not.toContain("fire");
  });

  it("never offers the word or its alternates in any group", () => {
    for (const group of Object.values(groupsOf(prosody.rhymes("fire")))) {
      expect(words(group)).not.toContain("fire");
    }
  });

  it("ranks everyday words ahead of rare or punctuated spellings at equal score", () => {
    const perfect = words(groupsOf(prosody.rhymes("fire")).perfect);
    expect(perfect.indexOf("tire")).toBeLessThan(perfect.indexOf("byer"));
    expect(perfect.indexOf("byer")).toBeLessThan(perfect.indexOf("fly-er"));
  });

  it("orders rhymes of equal phonetic quality by word rank, unranked words after", () => {
    const ranked = createProsody(
      FIXTURE,
      new Map([
        ["byer", 0],
        ["higher", 1],
      ]),
    );
    expect(words(groupsOf(ranked.rhymes("fire")).perfect)).toEqual([
      "byer",
      "higher",
      "tire",
      "fly-er",
    ]);
  });

  it("keeps a closer phonetic match ahead of a more common one", () => {
    const slant = words(
      groupsOf(createProsody(FIXTURE, new Map([["port", 0]])).rhymes("heart")).slant,
    );
    expect(slant.indexOf("hard")).toBeLessThan(slant.indexOf("port"));
  });

  it("separates slant, assonance, and consonance from perfect rhymes", () => {
    const groups = groupsOf(prosody.rhymes("heart"));
    expect(words(groups.perfect)).toEqual(["part"]);
    expect(words(groups.slant)).toEqual(expect.arrayContaining(["hard", "port"]));
    expect(words(groups.assonance)).toContain("car");
    expect(words(groups.consonance)).toContain("port");
    for (const kind of ["slant", "assonance", "consonance"] as const) {
      expect(words(groups[kind])).not.toContain("part");
    }
  });

  it("ranks the longest matching vowel run first among multisyllabic rhymes", () => {
    const multisyllabic = words(groupsOf(prosody.rhymes("elevator")).multisyllabic);
    expect(multisyllabic[0]).toBe("escalator");
    expect(multisyllabic).toContain("later");
  });

  it("caps every group at the requested limit", () => {
    for (const group of Object.values(groupsOf(prosody.rhymes("fire", { limit: 1 })))) {
      expect(group.length).toBeLessThanOrEqual(1);
    }
  });

  it("reports an unknown word instead of an empty rhyme list", () => {
    expect(prosody.rhymes("skrrtville")).toEqual({
      kind: "unknown",
      word: "skrrtville",
      estimatedSyllables: 2,
    });
  });
});

describe("analyzeLine", () => {
  it("spans alternate pronunciations and gives the primary stress per syllable", () => {
    const line = prosody.analyzeLine("Set the night on fire, tonight!");
    expect(line.tokens.map((t) => t.token)).toEqual([
      "Set",
      "the",
      "night",
      "on",
      "fire,",
      "tonight!",
    ]);
    expect(line.syllables).toEqual({ min: 7, max: 8 });
    expect(line.stress).toBe("10111001");
  });

  it("marks unknown syllables with ? and counts their estimate", () => {
    const line = prosody.analyzeLine("skrrtville — fire");
    expect(line.tokens.map((t) => t.analysis.kind)).toEqual(["unknown", "known"]);
    expect(line.syllables).toEqual({ min: 3, max: 4 });
    expect(line.stress).toBe("??10");
  });
});

describe("deliveries", () => {
  const meter = { bpm: 120, beatsPerBar: 4 };

  it("offers at least three playable candidates for an eight-syllable line", () => {
    const candidates = prosody.deliveries("set the night on fire tonight", meter);
    expect(candidates.length).toBeGreaterThanOrEqual(3);
    expect(candidates.length).toBeLessThanOrEqual(4);
    expect(new Set(candidates.map((d) => d.name)).size).toBe(candidates.length);
    for (const delivery of candidates) expectPlayable(delivery, 8, meter.beatsPerBar);
  });

  it("maps each syllable back to its word", () => {
    const [delivery] = prosody.deliveries("beautiful fire", meter);
    expect(delivery?.syllables.map((s) => [s.tokenIndex, s.stress])).toEqual([
      [0, "1"],
      [0, "0"],
      [0, "0"],
      [1, "1"],
      [1, "0"],
    ]);
  });

  it("puts the stressed syllable of an evenly spaced line on a beat", () => {
    const even = prosody.deliveries("beautiful", meter).find((d) => d.name === "even");
    const stressed = even?.syllables.find((s) => s.stress === "1");
    expect(stressed?.startTick ?? -1).toBeGreaterThanOrEqual(0);
    expect((stressed?.startTick ?? 1) % PPQ).toBe(0);
  });

  it("leads unstressed opening syllables into the downbeat of bar two as a pickup", () => {
    const pickup = prosody.deliveries("the elevator", meter).find((d) => d.name === "pickup");
    expect(pickup?.bars).toBe(2);
    expect(pickup?.syllables[0]?.startTick).toBeLessThan(meter.beatsPerBar * PPQ);
    expect(pickup?.syllables[1]?.startTick).toBe(meter.beatsPerBar * PPQ);
  });

  it("offers no pickup when the line opens on a stress", () => {
    const names = prosody.deliveries("heart on fire", meter).map((d) => d.name);
    expect(names).not.toContain("pickup");
  });

  it("keeps syllables at least an 8th apart when 16ths would be too fast to sing", () => {
    for (const delivery of prosody.deliveries("set the night on fire tonight", {
      bpm: 300,
      beatsPerBar: 4,
    })) {
      const starts = delivery.syllables.map((s) => s.startTick);
      for (let i = 1; i < starts.length; i++) {
        expect((starts[i] as number) - (starts[i - 1] as number)).toBeGreaterThanOrEqual(PPQ / 2);
      }
    }
  });

  it("fits a waltz bar", () => {
    const candidates = prosody.deliveries("beautiful elevator", { bpm: 100, beatsPerBar: 3 });
    expect(candidates.length).toBeGreaterThan(0);
    for (const delivery of candidates) expectPlayable(delivery, 7, 3);
  });

  it("returns nothing for a line without words", () => {
    expect(prosody.deliveries(" — ", meter)).toEqual([]);
  });

  it.each([
    { bpm: 0, beatsPerBar: 4 },
    { bpm: Number.NaN, beatsPerBar: 4 },
    { bpm: 120, beatsPerBar: 0 },
    { bpm: 120, beatsPerBar: 2.5 },
  ])("rejects an impossible meter %o", (bad) => {
    expect(() => prosody.deliveries("fire", bad)).toThrow(RangeError);
  });
});
