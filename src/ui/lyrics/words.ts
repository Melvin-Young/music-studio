/** A run of a line's text; words are tappable, separators are not. */
export interface Piece {
  text: string;
  start: number;
  /** Offsets of the word without surrounding punctuation, for replacement. */
  word: { start: number; end: number } | null;
}

const SEPARATOR = /[\s\u2013\u2014/-]+/g;
const CORE = /[\p{L}\p{N}'\u2019]+/u;

export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let cursor = 0;
  const push = (from: number, to: number, isWord: boolean) => {
    if (to <= from) return;
    const chunk = text.slice(from, to);
    const core = isWord ? CORE.exec(chunk) : null;
    out.push({
      text: chunk,
      start: from,
      word: core ? { start: from + core.index, end: from + core.index + core[0].length } : null,
    });
  };
  for (const match of text.matchAll(SEPARATOR)) {
    push(cursor, match.index, true);
    push(match.index, match.index + match[0].length, false);
    cursor = match.index + match[0].length;
  }
  push(cursor, text.length, true);
  return out;
}

/** Keeps the author's capitalisation when a suggestion replaces a word. */
export function matchCase(original: string, replacement: string): string {
  const first = original.charAt(0);
  return first !== first.toLowerCase()
    ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
    : replacement;
}
