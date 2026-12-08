import { sampleFrame } from "./ids";
import type { TranscriptWord } from "./lyricMatch";
import type { AudioSource, FrameRange, SourceRef, TextSource } from "./sources";

export const sourceActions = {
  organize: "Organize my material",
  finish: "Help me finish it",
  alternative: "Find another direction",
} as const;

export type DraftAction = keyof typeof sourceActions;
export type SourceAction = DraftAction | "direction" | "words" | "transcribe";
export interface Passage {
  text: string;
  ref: SourceRef;
}
export interface ProposedLine {
  text: string;
  origin: "quoted" | "rearranged" | "invented";
  sourceRefs: SourceRef[];
}
export interface Observation {
  category: "style" | "instrumentation" | "arrangement";
  text: string;
  sourceRefs: SourceRef[];
}

// Keep explicit studio commands out of direct insertion and generated lyric lines.
// The creative prompt also separates production prose, including less formulaic requests.
const studioCommand =
  /\b(?:make\s+(?:this|it|that|the\s+\w+)\s+(?:sound\s+)?(?:louder|quieter|softer|faster|slower)|(?:turn|bring)\s+(?:up|down)\s+(?:the\s+)?(?:volume|drums?|bass|vocals?)|(?:add|drop|mute|double|boost|cut|raise|lower)\s+(?:the\s+|more\s+|some\s+|a\s+)?(?:reverb|guitars?|vocals?|drums?|synths?|bass|volume|tempo)|(?:production|arrangement|instrumentation|mix)\s*(?:note\s*)?:)/i;
export const isProductionDirection = (text: string) => studioCommand.test(text);

export function textPassages(source: TextSource): Passage[] {
  const passages: Passage[] = [];
  for (const match of source.text.matchAll(/[^\r\n.!?;]+[.!?;]*/gu)) {
    const text = match[0].trim();
    if (!text) continue;
    const startChar = match.index + match[0].indexOf(text);
    passages.push({
      text,
      ref: { sourceId: source.id, range: { startChar, endChar: startChar + text.length } },
    });
  }
  return passages;
}

export function audioPassages(
  source: AudioSource,
  range: FrameRange,
  words: TranscriptWord[],
): Passage[] {
  const passages: Passage[] = [];
  let group: TranscriptWord[] = [];
  function flush() {
    const first = group[0];
    const last = group.at(-1);
    if (!first || !last) return;
    const start = sampleFrame(Math.max(range.start, Math.round(first.start * source.sampleRate)));
    const end = sampleFrame(Math.min(range.end, Math.round(last.end * source.sampleRate)));
    if (end > start)
      passages.push({
        text: group.map((w) => w.text).join(" "),
        ref: { sourceId: source.id, range: { start, end } },
      });
    group = [];
  }
  for (const w of words) {
    if (w.end * source.sampleRate <= range.start || w.start * source.sampleRate >= range.end)
      continue;
    const last = group.at(-1);
    if (last && (w.start - last.end >= 0.65 || /[.!?;]$/u.test(last.text))) flush();
    group.push(w);
  }
  flush();
  return passages;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") throw new Error("Unreadable proposal. Try again.");
  return value as Record<string, unknown>;
}

function evidence(value: unknown, passages: Passage[]) {
  if (!Array.isArray(value) || !value.length)
    throw new Error("A proposal is missing its source link.");
  return [...new Set(value)].map((index) => {
    const passage = Number.isSafeInteger(index) ? passages[index] : undefined;
    if (!passage) throw new Error("A proposal refers to a missing passage.");
    return passage;
  });
}

const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}’']+/gu) ?? [];

export function readProposal(raw: unknown, passages: Passage[], directionOnly: boolean) {
  const result = record(raw);
  if (!Array.isArray(result.lines) || !Array.isArray(result.observations))
    throw new Error("Incomplete proposal.");
  const lines: ProposedLine[] = result.lines.map((entry) => {
    const line = record(entry);
    const text = line.text;
    if (typeof text !== "string" || !text.trim() || /[\r\n]/u.test(text))
      throw new Error("Invalid lyric line.");
    const cited = evidence(line.passages, passages);
    if (
      directionOnly ||
      isProductionDirection(text) ||
      cited.some((p) => isProductionDirection(p.text))
    )
      throw new Error("A proposed lyric contains production direction. Try again.");
    const pool = cited.flatMap((p) => tokens(p.text));
    const quoted = cited.some((p) => p.text.trim() === text.trim());
    const rearranged = tokens(text).every((word) => {
      const index = pool.indexOf(word);
      if (index < 0) return false;
      pool.splice(index, 1);
      return true;
    });
    return {
      text: text.trim(),
      origin: quoted
        ? "quoted"
        : rearranged && line.origin === "rearranged"
          ? "rearranged"
          : "invented",
      sourceRefs: cited.map((p) => p.ref),
    };
  });
  const observations: Observation[] = result.observations.map((entry) => {
    const item = record(entry);
    const category = item.category;
    if (category !== "style" && category !== "instrumentation" && category !== "arrangement")
      throw new Error("Unknown production category.");
    if (typeof item.text !== "string" || !item.text.trim())
      throw new Error("Empty production note.");
    return {
      category,
      text: item.text.trim(),
      sourceRefs: evidence(item.passages, passages).map((p) => p.ref),
    };
  });
  return { lines, observations };
}
