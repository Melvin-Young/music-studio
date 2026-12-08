import { describe, expect, test } from "vitest";
import { type LineId, type LyricVersionId, type SourceId, sampleFrame } from "./ids";
import { commit, createHistory, fromText, headVersion, toText, undo } from "./lyrics";
import {
  audioPassages,
  isProductionDirection,
  readProposal,
  textPassages,
} from "./sourcesMaterial";

const sourceId = "memo" as SourceId;
const memo = {
  id: sourceId,
  kind: "audio" as const,
  storageId: "bytes",
  sampleRate: 100,
  lengthFrames: sampleFrame(400),
  label: "Memo",
  mimeType: "audio/wav",
  createdAt: 0,
};
const words = [
  { text: "Neon", start: 0, end: 0.45 },
  { text: "rain.", start: 0.5, end: 0.9 },
  { text: "Make", start: 1.1, end: 1.4 },
  { text: "this", start: 1.5, end: 1.8 },
  { text: "louder.", start: 1.9, end: 2.3 },
];
const passages = audioPassages(memo, { start: sampleFrame(0), end: memo.lengthFrames }, words);
describe("source passages", () => {
  test("separates production instructions in a mixed memo and rejects them as lyric lines", () => {
    expect(passages.filter((p) => !isProductionDirection(p.text)).map((p) => p.text)).toEqual([
      "Neon rain.",
    ]);
    const item = { text: "Make this louder.", passages: [1], origin: "quoted" };
    const observation = { ...item, category: "arrangement" };
    expect(() => readProposal({ lines: [item], observations: [] }, passages, false)).toThrow(
      "production direction",
    );
    expect(() =>
      readProposal(
        { lines: [{ ...item, text: "A louder world" }], observations: [] },
        passages,
        false,
      ),
    ).toThrow("production direction");
    const proposal = readProposal(
      {
        lines: [{ text: "Neon rain.", passages: [0], origin: "quoted" }],
        observations: [observation],
      },
      passages,
      false,
    );
    expect(proposal.lines).toEqual([
      {
        text: "Neon rain.",
        origin: "quoted",
        sourceRefs: [{ sourceId, range: { start: 0, end: 90 } }],
      },
    ]);
    expect(proposal.observations[0]?.sourceRefs).toEqual([
      { sourceId, range: { start: 110, end: 230 } },
    ]);
    expect(() =>
      readProposal(
        { lines: [{ text: "Neon rain.", passages: [0] }], observations: [] },
        passages,
        true,
      ),
    ).toThrow();
  });
  test("clips passage references at selected frames and preserves UTF-16 offsets", () => {
    expect(audioPassages(memo, { start: sampleFrame(50), end: sampleFrame(80) }, words)).toEqual([
      { text: "rain.", ref: { sourceId, range: { start: 50, end: 80 } } },
    ]);
    const note = {
      id: sourceId,
      kind: "text" as const,
      text: "🌙 Moon\r\n  Back home",
      createdAt: 0,
    };
    for (const p of textPassages(note)) {
      const r = p.ref.range;
      expect(r && "startChar" in r && note.text.slice(r.startChar, r.endChar)).toBe(p.text);
    }
  });
  test("checks evidence and never trusts a model label for invented text", () => {
    const lines = [
      { text: "rain Neon", origin: "rearranged", passages: [0] },
      { text: "Neon rain falls", origin: "quoted", passages: [0] },
    ];
    expect(
      readProposal({ lines, observations: [] }, passages, false).lines.map((l) => l.origin),
    ).toEqual(["rearranged", "invented"]);
    expect(() =>
      readProposal({ lines: [{ ...lines[0], passages: [99] }], observations: [] }, passages, false),
    ).toThrow("missing passage");
  });
  test("acceptance is one undo step and keeps the original locked line with its ID", () => {
    let i = 0;
    const ids = {
      lineId: () => String(++i) as LineId,
      versionId: () => String(++i) as LyricVersionId,
    };
    const sheet = fromText("Locked words\nEarlier draft", ids.lineId);
    const lockedId = sheet.order[0];
    const lockedLine = lockedId && sheet.lines[lockedId];
    if (!lockedLine) throw Error("Missing first line");
    lockedLine.locked = true;
    const before = createHistory(sheet, 0, ids.versionId());
    const proposed = readProposal(
      { lines: [{ text: "Neon rain.", passages: [0] }], observations: [] },
      passages,
      false,
    ).lines;
    const result = commit(
      before,
      { kind: "applySourceLines", afterLineId: null, draftId: "job", lines: proposed },
      3,
      ids,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw Error("commit failed");
    const after = headVersion(result.value).snapshot;
    expect(toText(after)).toBe("Locked words\nNeon rain.");
    expect(after.order[0]).toBe(lockedId);
    expect(after.lines[lockedLine.id]).toEqual(lockedLine);
    expect(after.order[1] && after.lines[after.order[1]]?.sourceRefs).toEqual(
      proposed[0]?.sourceRefs,
    );
    const previous = undo(result.value);
    expect(previous.ok && headVersion(previous.value).snapshot).toEqual(sheet);
  });
});
