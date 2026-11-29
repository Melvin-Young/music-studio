import { expect, test } from "vitest";
import type { LineId } from "./ids";
import { matchLyrics, needsLyricReview, type TranscriptWord } from "./lyricMatch";
import { fromText } from "./lyrics";

const snapshot = (text: string) => {
  let next = 0;
  const value = fromText(text, () => `line-${++next}` as LineId);
  for (const line of Object.values(value.lines)) line.locked = true;
  return value;
};
const transcript = (text: string): TranscriptWord[] =>
  text.split(" ").map((word, index) => ({ text: word, start: index, end: index + 1 }));

test("normalizes case and punctuation without discarding locked word identity", () => {
  const result = matchLyrics(snapshot("Don't let go!"), transcript("don’t LET go"));
  expect(result.words.map((word) => word.kind)).toEqual(["matched", "matched", "matched"]);
  expect(result.lockedMismatch).toBe(false);
});

test("tracks missing and changed locked words independently of extras", () => {
  const result = matchLyrics(
    snapshot("paper lanterns cross the sky"),
    transcript("paper boats cross sky"),
  );
  expect(result.words.map((word) => word.kind)).toEqual([
    "matched",
    "changed",
    "matched",
    "missing",
    "matched",
  ]);
  expect(result.lockedMismatch).toBe(true);
  expect(matchLyrics(snapshot("we go"), transcript("we we go")).extra).toEqual(["we"]);
});

test("a missing repeated word is not accepted by set membership", () => {
  const result = matchLyrics(snapshot("go go home"), transcript("go home"));
  expect(result.words.filter((word) => word.kind === "missing")).toHaveLength(1);
  expect(result.lockedMismatch).toBe(true);
});

test("repeating accepted chorus lines is informational, while novel words require review", () => {
  const lyrics = snapshot("paper boats\ncarry us home");
  const repeat = matchLyrics(lyrics, transcript("paper boats carry us home carry us home"));
  expect(repeat.repeatedLines).toEqual(["carry us home"]);
  expect(repeat.unexpected).toEqual([]);
  expect(needsLyricReview(repeat)).toBe(false);
  const novel = matchLyrics(lyrics, transcript("paper boats carry us home tonight"));
  expect(novel.unexpected).toEqual(["tonight"]);
  expect(needsLyricReview(novel)).toBe(true);
});

test("unlocked omissions are reported, but only locked omissions require review", () => {
  const lyrics = snapshot("paper boats carry us home");
  for (const line of Object.values(lyrics.lines)) line.locked = false;
  const result = matchLyrics(lyrics, transcript("paper boats home"));
  expect(result.words.filter((word) => word.kind === "missing")).toHaveLength(2);
  expect(needsLyricReview(result)).toBe(false);
  for (const line of Object.values(lyrics.lines)) line.locked = true;
  expect(needsLyricReview(matchLyrics(lyrics, transcript("paper boats home")))).toBe(true);
});
