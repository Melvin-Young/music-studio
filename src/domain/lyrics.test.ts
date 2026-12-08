import { describe, expect, it } from "vitest";
import type { LineId, LyricVersionId, SourceId } from "./ids";
import {
  applyCommand,
  commit,
  createHistory,
  fromText,
  headVersion,
  type IdGen,
  type LyricCommand,
  type LyricHistory,
  type LyricSnapshot,
  redo,
  TYPING_COALESCE_MS,
  toText,
  undo,
} from "./lyrics";
import type { Result } from "./result";

const idGen = (): IdGen => {
  let n = 0;
  return {
    lineId: () => `line-${++n}` as LineId,
    versionId: () => `version-${++n}` as LyricVersionId,
  };
};

const unwrap = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
};

const texts = (snapshot: LyricSnapshot): string[] => toText(snapshot).split("\n");

const lineIdAt = (snapshot: LyricSnapshot, index: number): LineId => {
  const id = snapshot.order[index];
  if (id === undefined) throw new Error(`no line at ${index}`);
  return id;
};

const apply = (snapshot: LyricSnapshot, command: LyricCommand, ids: IdGen) =>
  applyCommand(snapshot, command, ids.lineId);

describe("fromText / toText", () => {
  const messy =
    "Yo, I'm finna  ride 🚗💨 tonight\n\n  ¿Dónde estás, mi amor?\n雨の中で踊る\n\tمرحبا يا حبيبي\nZ̤̞͉ zalgo   trailing spaces   \n\n";

  it("round-trips multilingual text with blank lines and a trailing newline exactly", () => {
    const snapshot = fromText(messy, idGen().lineId);
    expect(toText(snapshot)).toBe(messy);
    expect(snapshot.order.map((id) => snapshot.lines[id]?.text)).toEqual([
      "Yo, I'm finna  ride 🚗💨 tonight",
      "",
      "  ¿Dónde estás, mi amor?",
      "雨の中で踊る",
      "\tمرحبا يا حبيبي",
      "Z̤̞͉ zalgo   trailing spaces   ",
      "",
      "",
    ]);
  });

  it("normalises CRLF and lone CR line endings to LF", () => {
    const snapshot = fromText("one\r\ntwo\rthree\r\n", idGen().lineId);
    expect(toText(snapshot)).toBe("one\ntwo\nthree\n");
  });

  it("gives every line its own id", () => {
    const snapshot = fromText("a\na\na", idGen().lineId);
    expect(new Set(snapshot.order).size).toBe(3);
  });
});

describe("applyCommand", () => {
  it("inserts pasted text after a line, keeping blank lines, spacing, and Unicode", () => {
    const ids = idGen();
    const sheet = fromText("first\nlast", ids.lineId);
    const pasted = "  ya feel me?\n\nnaïve 💯 ain't it\r\n";
    const { snapshot } = unwrap(
      apply(sheet, { kind: "insertLines", afterLineId: lineIdAt(sheet, 0), text: pasted }, ids),
    );
    expect(toText(snapshot)).toBe("first\n  ya feel me?\n\nnaïve 💯 ain't it\n\nlast");
  });

  it("inserts at the top when afterLineId is null", () => {
    const ids = idGen();
    const sheet = fromText("b", ids.lineId);
    const { snapshot } = unwrap(
      apply(sheet, { kind: "insertLines", afterLineId: null, text: "a" }, ids),
    );
    expect(toText(snapshot)).toBe("a\nb");
  });

  it("inserts a source's lines, each referring to exactly the characters it came from", () => {
    const ids = idGen();
    const sheet = fromText("mine", ids.lineId);
    const sourceId = "note-1" as SourceId;
    const note = "neon rain 🌧️\r\n\non the glass\rof a ¿café?";
    const { snapshot } = unwrap(
      apply(sheet, { kind: "insertLines", afterLineId: null, text: note, sourceId }, ids),
    );
    const inserted = snapshot.order.slice(0, 4).map((id) => snapshot.lines[id]);
    expect(inserted.map((line) => line?.text)).toEqual([
      "neon rain 🌧️",
      "",
      "on the glass",
      "of a ¿café?",
    ]);
    for (const line of inserted) {
      if (line?.text === "") {
        expect(line.sourceRefs).toEqual([]);
        continue;
      }
      const [ref] = line?.sourceRefs ?? [];
      const range = ref?.range && "startChar" in ref.range ? ref.range : undefined;
      expect(ref?.sourceId).toBe(sourceId);
      expect(note.slice(range?.startChar, range?.endChar)).toBe(line?.text);
    }
    expect(snapshot.lines[lineIdAt(snapshot, 4)]?.sourceRefs).toEqual([]);
  });

  it("keeps a sourced line's origin when its text is edited", () => {
    const ids = idGen();
    const sourceId = "note-1" as SourceId;
    const inserted = unwrap(
      apply(
        fromText("", ids.lineId),
        { kind: "insertLines", afterLineId: null, text: "neon rain", sourceId },
        ids,
      ),
    ).snapshot;
    const lineId = lineIdAt(inserted, 0);
    const { snapshot } = unwrap(
      apply(inserted, { kind: "setLineText", lineId, text: "neon rain falls" }, ids),
    );
    expect(snapshot.lines[lineId]?.sourceRefs).toEqual([
      { sourceId, range: { startChar: 0, endChar: 9 } },
    ]);
  });

  it("rejects a line break inside a single line's text", () => {
    const ids = idGen();
    const sheet = fromText("x", ids.lineId);
    const result = apply(
      sheet,
      { kind: "setLineText", lineId: lineIdAt(sheet, 0), text: "a\nb" },
      ids,
    );
    expect(result).toEqual({
      ok: false,
      error: { kind: "line-break-in-text", lineId: lineIdAt(sheet, 0) },
    });
  });

  it("replaceRange swaps a word for a suggestion and records the suggestion kind", () => {
    const ids = idGen();
    const sheet = fromText("I got the fire", ids.lineId);
    const lineId = lineIdAt(sheet, 0);
    const outcome = unwrap(
      apply(
        sheet,
        {
          kind: "replaceRange",
          lineId,
          start: 10,
          end: 14,
          text: "desire",
          suggestionKind: "perfect",
        },
        ids,
      ),
    );
    expect(toText(outcome.snapshot)).toBe("I got the desire");
    expect(outcome.reason).toEqual({ kind: "insert-suggestion", suggestionKind: "perfect" });
  });

  it("rejects a char range outside the line", () => {
    const ids = idGen();
    const sheet = fromText("short", ids.lineId);
    const lineId = lineIdAt(sheet, 0);
    const result = apply(
      sheet,
      { kind: "replaceRange", lineId, start: 3, end: 9, text: "x", suggestionKind: "perfect" },
      ids,
    );
    expect(result.ok || result.error.kind).toBe("char-range-invalid");
  });

  describe("locked lines", () => {
    const setup = () => {
      const ids = idGen();
      const sheet = fromText("intro\nkeep this 🔒 exactly  \nverse a\nverse b", ids.lineId);
      const locked = lineIdAt(sheet, 1);
      const snapshot = unwrap(
        apply(sheet, { kind: "setLocked", lineId: locked, locked: true }, ids),
      ).snapshot;
      return { ids, snapshot, locked };
    };
    const lockedError = (lineId: LineId) => ({ ok: false, error: { kind: "line-locked", lineId } });

    it("rejects editing, deleting, replacing within, or moving the locked line, naming it", () => {
      const { ids, snapshot, locked } = setup();
      const rejected: LyricCommand[] = [
        { kind: "setLineText", lineId: locked, text: "changed" },
        { kind: "deleteLines", lineIds: [lineIdAt(snapshot, 0), locked] },
        {
          kind: "replaceRange",
          lineId: locked,
          start: 0,
          end: 4,
          text: "lose",
          suggestionKind: "slant",
        },
        {
          kind: "moveLines",
          fromLineId: lineIdAt(snapshot, 0),
          toLineId: locked,
          afterLineId: null,
        },
      ];
      for (const command of rejected) {
        expect(apply(snapshot, command, ids)).toEqual(lockedError(locked));
      }
    });

    it("moves unlocked lines past the locked line and leaves its text byte-identical", () => {
      const { ids, snapshot, locked } = setup();
      const before = snapshot.lines[locked]?.text;
      const moved = unwrap(
        apply(
          snapshot,
          {
            kind: "moveLines",
            fromLineId: lineIdAt(snapshot, 2),
            toLineId: lineIdAt(snapshot, 3),
            afterLineId: null,
          },
          ids,
        ),
      ).snapshot;
      const back = unwrap(
        apply(
          moved,
          {
            kind: "moveLines",
            fromLineId: lineIdAt(moved, 0),
            toLineId: lineIdAt(moved, 0),
            afterLineId: locked,
          },
          ids,
        ),
      ).snapshot;
      expect(texts(moved)).toEqual(["verse a", "verse b", "intro", "keep this 🔒 exactly  "]);
      expect(texts(back)).toEqual(["verse b", "intro", "keep this 🔒 exactly  ", "verse a"]);
      expect(back.lines[locked]).toEqual({ ...snapshot.lines[locked], text: before });
    });

    it("allows unlocking, after which the line is editable", () => {
      const { ids, snapshot, locked } = setup();
      const unlocked = unwrap(
        apply(snapshot, { kind: "setLocked", lineId: locked, locked: false }, ids),
      ).snapshot;
      const edited = unwrap(
        apply(unlocked, { kind: "setLineText", lineId: locked, text: "free" }, ids),
      );
      expect(texts(edited.snapshot)[1]).toBe("free");
    });
  });

  it("duplicateLines copies a range after itself with new ids and identical text", () => {
    const ids = idGen();
    const sheet = fromText("hook one\nhook two\noutro", ids.lineId);
    const { snapshot } = unwrap(
      apply(
        sheet,
        { kind: "duplicateLines", fromLineId: lineIdAt(sheet, 0), toLineId: lineIdAt(sheet, 1) },
        ids,
      ),
    );
    expect(texts(snapshot)).toEqual(["hook one", "hook two", "hook one", "hook two", "outro"]);
    expect(new Set(snapshot.order).size).toBe(5);
    expect(snapshot.order.slice(2, 4)).not.toContain(lineIdAt(sheet, 0));
    expect(snapshot.order.slice(2, 4)).not.toContain(lineIdAt(sheet, 1));
  });

  it("rejects moving a range after one of its own lines", () => {
    const ids = idGen();
    const sheet = fromText("a\nb\nc", ids.lineId);
    const result = apply(
      sheet,
      {
        kind: "moveLines",
        fromLineId: lineIdAt(sheet, 0),
        toLineId: lineIdAt(sheet, 1),
        afterLineId: lineIdAt(sheet, 1),
      },
      ids,
    );
    expect(result.ok || result.error.kind).toBe("move-target-in-range");
  });

  it("sets a section label on the line that starts the section", () => {
    const ids = idGen();
    const sheet = fromText("a\nb", ids.lineId);
    const lineId = lineIdAt(sheet, 1);
    const { snapshot } = unwrap(
      apply(sheet, { kind: "setSectionLabel", lineId, label: "Chorus" }, ids),
    );
    expect(snapshot.lines[lineId]?.sectionLabel).toBe("Chorus");
    expect(toText(snapshot)).toBe("a\nb");
  });
});

describe("history", () => {
  const start = (text: string) => {
    const ids = idGen();
    const history = createHistory(fromText(text, ids.lineId), 0, ids.versionId());
    return { ids, history, lineId: lineIdAt(headVersion(history).snapshot, 0) };
  };
  const headText = (history: LyricHistory) => toText(headVersion(history).snapshot);
  const undoSteps = (history: LyricHistory): number => {
    let steps = 0;
    for (let h = undo(history); h.ok; h = undo(h.value)) steps++;
    return steps;
  };
  const type = (ids: IdGen, history: LyricHistory, lineId: LineId, typed: [string, number][]) =>
    typed.reduce(
      (h, [text, at]) => unwrap(commit(h, { kind: "setLineText", lineId, text }, at, ids)),
      history,
    );

  it("coalesces five keystrokes within 2s into one undo step", () => {
    const { ids, history, lineId } = start("");
    const typed = type(ids, history, lineId, [
      ["h", 0],
      ["he", 400],
      ["hel", 800],
      ["hell", 1200],
      ["hello", 1600],
    ]);
    expect(headText(typed)).toBe("hello");
    expect(undoSteps(typed)).toBe(1);
    expect(headText(unwrap(undo(typed)))).toBe("");
  });

  it("splits typing into two undo steps after a pause longer than 2s", () => {
    const { ids, history, lineId } = start("");
    const typed = type(ids, history, lineId, [
      ["h", 0],
      ["hi", 500],
      ["hi ", 500 + TYPING_COALESCE_MS + 1],
      ["hi y", 3000],
    ]);
    expect(undoSteps(typed)).toBe(2);
    expect(headText(unwrap(undo(typed)))).toBe("hi");
  });

  it("does not coalesce typing across another command", () => {
    const { ids, history, lineId } = start("a\nb");
    const second = lineIdAt(headVersion(history).snapshot, 1);
    let h = type(ids, history, lineId, [["ab", 0]]);
    h = unwrap(commit(h, { kind: "setLocked", lineId: second, locked: true }, 100, ids));
    h = type(ids, h, lineId, [["abc", 200]]);
    expect(undoSteps(h)).toBe(3);
  });

  it("one undo removes every line inserted from a source", () => {
    const { ids, history, lineId } = start("mine");
    const command: LyricCommand = {
      kind: "insertLines",
      afterLineId: lineId,
      text: "neon rain\non the glass",
      sourceId: "note-1" as SourceId,
    };
    const inserted = unwrap(commit(history, command, 0, ids));
    expect(headText(inserted)).toBe("mine\nneon rain\non the glass");
    expect(headText(unwrap(undo(inserted)))).toBe("mine");
  });

  it("undo then redo returns to the same text", () => {
    const { ids, history, lineId } = start("one");
    const edited = type(ids, history, lineId, [["two", 0]]);
    const back = unwrap(redo(unwrap(undo(edited))));
    expect(headText(back)).toBe("two");
    expect(back.headId).toBe(edited.headId);
  });

  it("a new commit after undo clears redo", () => {
    const { ids, history, lineId } = start("one");
    const edited = type(ids, history, lineId, [["two", 0]]);
    const undone = unwrap(undo(edited));
    const branched = type(ids, undone, lineId, [["three", 100]]);
    expect(headText(branched)).toBe("three");
    expect(redo(branched)).toEqual({ ok: false, error: { kind: "nothing-to-redo" } });
    expect(headText(unwrap(undo(branched)))).toBe("one");
  });

  it("typing right after an undo starts a new step instead of rewriting the undone-to version", () => {
    const { ids, history, lineId } = start("one\nother");
    const other = lineIdAt(headVersion(history).snapshot, 1);
    let h = type(ids, history, lineId, [["two", 0]]);
    h = unwrap(commit(h, { kind: "setLocked", lineId: other, locked: true }, 100, ids));
    h = type(ids, unwrap(undo(h)), lineId, [["two?", 200]]);
    expect(headText(unwrap(undo(h)))).toBe("two\nother");
  });

  it("undo at the root is an error result, not a throw", () => {
    const { history } = start("only");
    expect(undo(history)).toEqual({ ok: false, error: { kind: "nothing-to-undo" } });
  });

  it("a rejected command leaves history unchanged", () => {
    const { ids, history, lineId } = start("locked");
    const locked = unwrap(commit(history, { kind: "setLocked", lineId, locked: true }, 0, ids));
    const result = commit(locked, { kind: "setLineText", lineId, text: "x" }, 10, ids);
    expect(result).toEqual({ ok: false, error: { kind: "line-locked", lineId } });
    expect(headText(locked)).toBe("locked");
  });
});
