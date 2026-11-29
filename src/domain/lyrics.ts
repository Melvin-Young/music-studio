import type { LineId, LyricVersionId, SourceId } from "./ids";
import { err, ok, type Result } from "./result";
import type { SourceRef } from "./sources";

export interface LyricLine {
  id: LineId;
  /** Never contains a line break. */
  text: string;
  locked: boolean;
  sourceRefs: SourceRef[];
  /** Non-null on the line that starts a section; the section runs to the next labelled line. */
  sectionLabel: string | null;
}

/** Preserve the author's locked anchors while sequencing a proposed replacement. */
export function withLockedLines<T extends { text: string }>(
  snapshot: LyricSnapshot,
  proposed: readonly T[],
): (T | LyricLine)[] {
  const ordered: (T | LyricLine)[] = [...proposed];
  snapshot.order.forEach((id, index) => {
    const line = snapshot.lines[id];
    if (line?.locked) ordered.splice(Math.min(index, ordered.length), 0, line);
  });
  return ordered;
}

export interface LyricSnapshot {
  lines: Record<LineId, LyricLine>;
  /** The sheet, top to bottom. */
  order: LineId[];
}

export type EditReason =
  | { kind: "initial" }
  | { kind: "typing"; lineId: LineId }
  | { kind: "insert" }
  | { kind: "insert-suggestion"; suggestionKind: string }
  | { kind: "delete" }
  | { kind: "reorder" }
  | { kind: "duplicate" }
  | { kind: "lock" }
  | { kind: "section" };

export interface LyricVersion {
  id: LyricVersionId;
  parentId: LyricVersionId | null;
  snapshot: LyricSnapshot;
  reason: EditReason;
  createdAt: number;
}

/** `fromLineId`..`toLineId` name an inclusive contiguous range in sheet order. */
export type LyricCommand =
  | { kind: "setLineText"; lineId: LineId; text: string }
  /**
   * `afterLineId: null` inserts at the top. With `sourceId`, `text` is that source's whole text
   * and each non-empty inserted line refers to the characters it came from.
   */
  | { kind: "insertLines"; afterLineId: LineId | null; text: string; sourceId?: SourceId }
  | {
      kind: "applySourceLines";
      afterLineId: LineId | null;
      draftId?: string;
      proposalId?: string;
      lines: { text: string; sourceRefs: SourceRef[] }[];
    }
  | { kind: "deleteLines"; lineIds: LineId[] }
  | { kind: "moveLines"; fromLineId: LineId; toLineId: LineId; afterLineId: LineId | null }
  /** Copies land directly after the range, unlocked. */
  | { kind: "duplicateLines"; fromLineId: LineId; toLineId: LineId }
  | { kind: "setLocked"; lineId: LineId; locked: boolean }
  /** `start`/`end` are UTF-16 offsets into the line, end exclusive, as a textarea reports them. */
  | {
      kind: "replaceRange";
      lineId: LineId;
      start: number;
      end: number;
      text: string;
      suggestionKind: string;
    }
  | { kind: "setSectionLabel"; lineId: LineId; label: string | null };

export type EditError =
  | { kind: "line-not-found"; lineId: LineId }
  | { kind: "line-locked"; lineId: LineId }
  | { kind: "line-break-in-text"; lineId: LineId }
  | { kind: "range-reversed"; fromLineId: LineId; toLineId: LineId }
  | { kind: "char-range-invalid"; lineId: LineId; start: number; end: number; length: number }
  | { kind: "move-target-in-range"; afterLineId: LineId };

export interface EditOutcome {
  snapshot: LyricSnapshot;
  reason: EditReason;
}

const LINE_BREAK = /\r\n?|\n/;

/** The one normalisation: CRLF and lone CR line endings become LF. */
const splitLines = (text: string): string[] => text.split(LINE_BREAK);

/** `splitLines`, with each line's UTF-16 range in `text`. */
const splitLinesWithRanges = (text: string): { text: string; startChar: number }[] => {
  let startChar = 0;
  return splitLines(text).map((line) => {
    const at = startChar;
    startChar += line.length;
    startChar += text.startsWith("\r\n", startChar) ? 2 : 1;
    return { text: line, startChar: at };
  });
};

const newLine = (id: LineId, text: string): LyricLine => ({
  id,
  text,
  locked: false,
  sourceRefs: [],
  sectionLabel: null,
});

const lineOf = (snapshot: LyricSnapshot, id: LineId): LyricLine => {
  const line = snapshot.lines[id];
  if (!line) throw new Error(`snapshot order names missing line ${id}`);
  return line;
};

export function fromText(text: string, newLineId: () => LineId): LyricSnapshot {
  const lines: Record<LineId, LyricLine> = {};
  const order = splitLines(text).map((lineText) => {
    const line = newLine(newLineId(), lineText);
    lines[line.id] = line;
    return line.id;
  });
  return { lines, order };
}

/** Inverse of `fromText` for LF text; lines are joined with LF. */
export const toText = (snapshot: LyricSnapshot): string =>
  snapshot.order.map((id) => lineOf(snapshot, id).text).join("\n");

const findLine = (snapshot: LyricSnapshot, lineId: LineId): Result<LyricLine, EditError> => {
  const line = snapshot.lines[lineId];
  return line ? ok(line) : err({ kind: "line-not-found", lineId });
};

const unlockedLine = (snapshot: LyricSnapshot, lineId: LineId): Result<LyricLine, EditError> => {
  const found = findLine(snapshot, lineId);
  if (found.ok && found.value.locked) return err({ kind: "line-locked", lineId });
  return found;
};

const positionOf = (snapshot: LyricSnapshot, lineId: LineId): Result<number, EditError> => {
  const index = snapshot.order.indexOf(lineId);
  return index === -1 ? err({ kind: "line-not-found", lineId }) : ok(index);
};

/** Index at which inserted lines start. */
const insertionIndex = (
  snapshot: LyricSnapshot,
  afterLineId: LineId | null,
): Result<number, EditError> => {
  if (afterLineId === null) return ok(0);
  const index = positionOf(snapshot, afterLineId);
  return index.ok ? ok(index.value + 1) : index;
};

/** Inclusive start and exclusive end indices of a contiguous range. */
const rangeOf = (
  snapshot: LyricSnapshot,
  fromLineId: LineId,
  toLineId: LineId,
): Result<[number, number], EditError> => {
  const from = positionOf(snapshot, fromLineId);
  if (!from.ok) return from;
  const to = positionOf(snapshot, toLineId);
  if (!to.ok) return to;
  if (to.value < from.value) return err({ kind: "range-reversed", fromLineId, toLineId });
  return ok([from.value, to.value + 1]);
};

const singleLineText = (lineId: LineId, text: string): Result<string, EditError> =>
  LINE_BREAK.test(text) ? err({ kind: "line-break-in-text", lineId }) : ok(text);

const withLine = (snapshot: LyricSnapshot, line: LyricLine): LyricSnapshot => ({
  lines: { ...snapshot.lines, [line.id]: line },
  order: snapshot.order,
});

const withInserted = (
  snapshot: LyricSnapshot,
  index: number,
  inserted: LyricLine[],
): LyricSnapshot => {
  const lines = { ...snapshot.lines };
  for (const line of inserted) lines[line.id] = line;
  const order = [...snapshot.order];
  order.splice(index, 0, ...inserted.map((line) => line.id));
  return { lines, order };
};

/**
 * Applies one edit. Any command that would change the text, position, or existence of a
 * locked line fails with `line-locked`; lines around a locked line may still move.
 * `newLineId` is called once per line the command creates.
 */
export function applyCommand(
  snapshot: LyricSnapshot,
  command: LyricCommand,
  newLineId: () => LineId,
): Result<EditOutcome, EditError> {
  switch (command.kind) {
    case "setLineText": {
      const line = unlockedLine(snapshot, command.lineId);
      if (!line.ok) return line;
      const text = singleLineText(command.lineId, command.text);
      if (!text.ok) return text;
      return ok({
        snapshot: withLine(snapshot, { ...line.value, text: text.value }),
        reason: { kind: "typing", lineId: command.lineId },
      });
    }
    case "insertLines": {
      const index = insertionIndex(snapshot, command.afterLineId);
      if (!index.ok) return index;
      const { sourceId } = command;
      const inserted = splitLinesWithRanges(command.text).map(({ text, startChar }) => {
        const line = newLine(newLineId(), text);
        if (sourceId === undefined || text === "") return line;
        const range = { startChar, endChar: startChar + text.length };
        return { ...line, sourceRefs: [{ sourceId, range }] };
      });
      return ok({
        snapshot: withInserted(snapshot, index.value, inserted),
        reason: { kind: "insert" },
      });
    }
    case "applySourceLines": {
      const inserted: LyricLine[] = [];
      for (const entry of command.lines) {
        const id = newLineId();
        const checked = singleLineText(id, entry.text);
        if (!checked.ok) return checked;
        inserted.push({ ...newLine(id, entry.text), sourceRefs: entry.sourceRefs });
      }
      if (command.draftId) {
        const ordered = withLockedLines(snapshot, inserted);
        const lines = Object.fromEntries(ordered.map((line) => [line.id, line]));
        return ok({
          snapshot: { lines, order: ordered.map((line) => line.id) },
          reason: { kind: "insert-suggestion", suggestionKind: command.draftId },
        });
      }
      const index = insertionIndex(snapshot, command.afterLineId);
      if (!index.ok) return index;
      return ok({
        snapshot: withInserted(snapshot, index.value, inserted),
        reason: command.proposalId
          ? { kind: "insert-suggestion", suggestionKind: command.proposalId }
          : { kind: "insert" },
      });
    }
    case "deleteLines": {
      const doomed = new Set(command.lineIds);
      for (const lineId of doomed) {
        const line = unlockedLine(snapshot, lineId);
        if (!line.ok) return line;
      }
      const lines = { ...snapshot.lines };
      for (const lineId of doomed) delete lines[lineId];
      return ok({
        snapshot: { lines, order: snapshot.order.filter((id) => !doomed.has(id)) },
        reason: { kind: "delete" },
      });
    }
    case "moveLines": {
      const range = rangeOf(snapshot, command.fromLineId, command.toLineId);
      if (!range.ok) return range;
      const [start, end] = range.value;
      const moving = snapshot.order.slice(start, end);
      const locked = moving.find((id) => lineOf(snapshot, id).locked);
      if (locked) return err({ kind: "line-locked", lineId: locked });
      const { afterLineId } = command;
      if (afterLineId !== null && moving.includes(afterLineId)) {
        return err({ kind: "move-target-in-range", afterLineId });
      }
      const rest = [...snapshot.order.slice(0, start), ...snapshot.order.slice(end)];
      const remaining: LyricSnapshot = { lines: snapshot.lines, order: rest };
      const index = insertionIndex(remaining, afterLineId);
      if (!index.ok) return index;
      rest.splice(index.value, 0, ...moving);
      return ok({ snapshot: { lines: snapshot.lines, order: rest }, reason: { kind: "reorder" } });
    }
    case "duplicateLines": {
      const range = rangeOf(snapshot, command.fromLineId, command.toLineId);
      if (!range.ok) return range;
      const [start, end] = range.value;
      const copies = snapshot.order.slice(start, end).map((id) => ({
        ...lineOf(snapshot, id),
        id: newLineId(),
        locked: false,
      }));
      return ok({ snapshot: withInserted(snapshot, end, copies), reason: { kind: "duplicate" } });
    }
    case "setLocked": {
      const line = findLine(snapshot, command.lineId);
      if (!line.ok) return line;
      return ok({
        snapshot: withLine(snapshot, { ...line.value, locked: command.locked }),
        reason: { kind: "lock" },
      });
    }
    case "replaceRange": {
      const line = unlockedLine(snapshot, command.lineId);
      if (!line.ok) return line;
      const { lineId, start, end } = command;
      const current = line.value.text;
      const inBounds =
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        start <= end &&
        end <= current.length;
      if (!inBounds) {
        return err({ kind: "char-range-invalid", lineId, start, end, length: current.length });
      }
      const inserted = singleLineText(lineId, command.text);
      if (!inserted.ok) return inserted;
      const text = current.slice(0, start) + inserted.value + current.slice(end);
      return ok({
        snapshot: withLine(snapshot, { ...line.value, text }),
        reason: { kind: "insert-suggestion", suggestionKind: command.suggestionKind },
      });
    }
    case "setSectionLabel": {
      const line = findLine(snapshot, command.lineId);
      if (!line.ok) return line;
      return ok({
        snapshot: withLine(snapshot, { ...line.value, sectionLabel: command.label }),
        reason: { kind: "section" },
      });
    }
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}

export interface LyricHistory {
  versions: Record<LyricVersionId, LyricVersion>;
  headId: LyricVersionId;
  /** Most recently undone version last. */
  redo: LyricVersionId[];
}

export interface IdGen {
  lineId: () => LineId;
  versionId: () => LyricVersionId;
}

export type HistoryError = { kind: "nothing-to-undo" } | { kind: "nothing-to-redo" };

/** Keystrokes on one line closer together than this share an undo step. */
export const TYPING_COALESCE_MS = 2000;

export function createHistory(
  snapshot: LyricSnapshot,
  now: number,
  versionId: LyricVersionId,
): LyricHistory {
  const root: LyricVersion = {
    id: versionId,
    parentId: null,
    snapshot,
    reason: { kind: "initial" },
    createdAt: now,
  };
  return { versions: { [versionId]: root }, headId: versionId, redo: [] };
}

const versionOf = (history: LyricHistory, id: LyricVersionId): LyricVersion => {
  const version = history.versions[id];
  if (!version) throw new Error(`history names missing version ${id}`);
  return version;
};

export const headVersion = (history: LyricHistory): LyricVersion =>
  versionOf(history, history.headId);

/**
 * Applies `command` as a new head version and clears redo. Typing that continues the
 * head's typing on the same line within `TYPING_COALESCE_MS` replaces the head instead,
 * so one undo removes the whole burst.
 */
export function commit(
  history: LyricHistory,
  command: LyricCommand,
  now: number,
  ids: IdGen,
): Result<LyricHistory, EditError> {
  const head = headVersion(history);
  const applied = applyCommand(head.snapshot, command, ids.lineId);
  if (!applied.ok) return applied;
  // A head with redo entries has children; replacing it would orphan them.
  const coalesce =
    command.kind === "setLineText" &&
    head.reason.kind === "typing" &&
    head.reason.lineId === command.lineId &&
    history.redo.length === 0 &&
    now - head.createdAt <= TYPING_COALESCE_MS;
  const version: LyricVersion = {
    id: ids.versionId(),
    parentId: coalesce ? head.parentId : head.id,
    snapshot: applied.value.snapshot,
    reason: applied.value.reason,
    createdAt: now,
  };
  const versions: Record<LyricVersionId, LyricVersion> = {
    ...history.versions,
    [version.id]: version,
  };
  // The superseded head gets a fresh id rather than mutating, so any id already handed out
  // (for example to a generation job) keeps naming the exact text it saw.
  if (coalesce) delete versions[head.id];
  return ok({ versions, headId: version.id, redo: [] });
}

export function undo(history: LyricHistory): Result<LyricHistory, HistoryError> {
  const { parentId } = headVersion(history);
  if (parentId === null) return err({ kind: "nothing-to-undo" });
  return ok({ ...history, headId: parentId, redo: [...history.redo, history.headId] });
}

export function redo(history: LyricHistory): Result<LyricHistory, HistoryError> {
  const next = history.redo.at(-1);
  if (next === undefined) return err({ kind: "nothing-to-redo" });
  return ok({ ...history, headId: next, redo: history.redo.slice(0, -1) });
}
