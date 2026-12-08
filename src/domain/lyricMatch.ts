import type { LineId } from "./ids";
import type { LyricSnapshot } from "./lyrics";

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

export interface WordMatch {
  position: number;
  expected: string;
  heard: string;
  lineId: LineId;
  locked: boolean;
  kind: "matched" | "missing" | "changed";
}

export interface LyricMatch {
  status: "checked" | "unavailable";
  words: WordMatch[];
  extra: string[];
  /** Optional for takes stored before repeat-aware checking was introduced. */
  repeatedLines?: string[];
  unexpected?: string[];
  transcript: TranscriptWord[];
  lockedMismatch: boolean;
  detail: string;
}

export const tokens = (text: string): string[] =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("’", "'")
    .match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) ?? [];

/** Deterministic edit alignment, not a claim that speech recognition is ground truth. */
export function matchLyrics(snapshot: LyricSnapshot, transcript: TranscriptWord[]): LyricMatch {
  const expected = snapshot.order.flatMap((lineId) => {
    const line = snapshot.lines[lineId];
    return line ? tokens(line.text).map((text) => ({ text, lineId, locked: line.locked })) : [];
  });
  const heard = transcript.flatMap((word) => tokens(word.text));
  // Bound quadratic work and the eventual Convex document size.
  if (expected.length > 2000 || heard.length > 4000)
    throw new Error("Lyric check exceeds word limit");
  const cost = Array.from({ length: expected.length + 1 }, () => new Uint16Array(heard.length + 1));
  const at = <T>(values: ArrayLike<T>, index: number): T => {
    const value = values[index];
    if (value === undefined) throw new Error("Invalid alignment index");
    return value;
  };
  const row = (index: number) => at(cost, index);
  const cell = (i: number, j: number) => at(row(i), j);
  for (let i = 0; i <= expected.length; i++) row(i)[0] = i;
  for (let j = 0; j <= heard.length; j++) row(0)[j] = j;
  for (let i = 1; i <= expected.length; i++) {
    for (let j = 1; j <= heard.length; j++) {
      row(i)[j] = Math.min(
        cell(i - 1, j) + 1,
        cell(i, j - 1) + 1,
        cell(i - 1, j - 1) + (at(expected, i - 1).text === heard[j - 1] ? 0 : 1),
      );
    }
  }
  const words: WordMatch[] = [];
  const extra: string[] = [];
  let i = expected.length;
  let j = heard.length;
  while (i || j) {
    const word = expected[i - 1];
    const same = word?.text === heard[j - 1];
    if (word && j && row(i)[j] === cell(i - 1, j - 1) + (same ? 0 : 1)) {
      words.push({
        position: i - 1,
        expected: word.text,
        heard: at(heard, j - 1),
        lineId: word.lineId,
        locked: word.locked,
        kind: same ? "matched" : "changed",
      });
      i--;
      j--;
    } else if (word && row(i)[j] === cell(i - 1, j) + 1) {
      words.push({
        position: i - 1,
        expected: word.text,
        heard: "",
        lineId: word.lineId,
        locked: word.locked,
        kind: "missing",
      });
      i--;
    } else {
      j--;
      extra.push(at(heard, j));
    }
  }
  words.reverse();
  extra.reverse();
  const vocabulary = new Set(expected.map((word) => word.text));
  const unexpected = heard.filter((word) => !vocabulary.has(word));
  const acceptedLines = snapshot.order
    .map((id) => tokens(snapshot.lines[id]?.text ?? ""))
    .filter((line) => line.length > 0)
    .sort((a, b) => b.length - a.length);
  const repeatedLines: string[] = [];
  for (let cursor = 0; cursor < extra.length; ) {
    const repeated = acceptedLines.find((line) =>
      line.every((word, offset) => extra[cursor + offset] === word),
    );
    if (repeated) {
      repeatedLines.push(repeated.join(" "));
      cursor += repeated.length;
    } else cursor++;
  }
  return {
    status: "checked",
    words,
    extra,
    repeatedLines,
    unexpected,
    transcript,
    lockedMismatch: words.some((word) => word.locked && word.kind !== "matched"),
    detail: "Automated transcript comparison; listen before accepting.",
  };
}

export const needsLyricReview = (match: LyricMatch): boolean =>
  match.status === "unavailable" ||
  match.lockedMismatch ||
  (match.unexpected ?? match.extra).length > 0;
