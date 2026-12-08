import { describe, expect, it } from "vitest";
import { matchCase, pieces } from "./words.ts";

describe("pieces", () => {
  it("rebuilds the line exactly and offers only the word itself for replacement", () => {
    const text = "Oh, city—lights don't sleep!";
    const parts = pieces(text);
    expect(parts.map((p) => p.text).join("")).toBe(text);
    const words = parts.flatMap((p) => (p.word ? [text.slice(p.word.start, p.word.end)] : []));
    expect(words).toEqual(["Oh", "city", "lights", "don't", "sleep"]);
  });

  it("does not offer a bare punctuation run as a word", () => {
    expect(pieces("... / !").every((p) => p.word === null)).toBe(true);
  });
});

describe("matchCase", () => {
  it("capitalises a suggestion that replaces a capitalised word", () => {
    expect(matchCase("City", "pity")).toBe("Pity");
    expect(matchCase("city", "pity")).toBe("pity");
  });
});
