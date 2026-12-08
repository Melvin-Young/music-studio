import type { SampleFrame, SourceId } from "./ids";

export interface TextSource {
  kind: "text";
  id: SourceId;
  text: string;
  createdAt: number;
}

export interface AudioSource {
  kind: "audio";
  id: SourceId;
  storageId: string;
  sampleRate: number;
  lengthFrames: SampleFrame;
  peaks?: number[];
  mimeType: string;
  /** What the author sees, e.g. "voice memo" or the imported file name. */
  label: string;
  createdAt: number;
}

export type Source = TextSource | AudioSource;

export interface FrameRange {
  start: SampleFrame;
  end: SampleFrame;
}

/** UTF-16 code unit offsets into a text source, end exclusive. */
export interface CharRange {
  startChar: number;
  endChar: number;
}

export interface SourceRef {
  sourceId: SourceId;
  range?: FrameRange | CharRange;
}

const EXCERPT_CODE_POINTS = 24;

const formatClock = (frames: number, sampleRate: number): string => {
  const total = Math.floor(frames / sampleRate);
  const seconds = total % 60;
  return `${Math.floor(total / 60)}:${seconds.toString().padStart(2, "0")}`;
};

const excerpt = (text: string): string => {
  const codePoints = Array.from(text.replace(/\s+/g, " ").trim());
  return codePoints.length > EXCERPT_CODE_POINTS
    ? `${codePoints.slice(0, EXCERPT_CODE_POINTS).join("")}…`
    : codePoints.join("");
};

/**
 * Short UI label for where a line came from, e.g. `voice memo 0:12-0:31`.
 * A range of the wrong kind for the source is ignored rather than rendered as nonsense.
 */
export function describeSourceRef(ref: SourceRef, source: Source): string {
  const range = ref.range;
  switch (source.kind) {
    case "audio":
      return range && "start" in range
        ? `${source.label} ${formatClock(range.start, source.sampleRate)}-${formatClock(range.end, source.sampleRate)}`
        : source.label;
    case "text": {
      const quoted =
        range && "startChar" in range
          ? source.text.slice(range.startChar, range.endChar)
          : source.text;
      return `text "${excerpt(quoted)}"`;
    }
    default: {
      const unreachable: never = source;
      return unreachable;
    }
  }
}
