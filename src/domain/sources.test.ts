import { describe, expect, it } from "vitest";
import { type SourceId, sampleFrame } from "./ids";
import { type AudioSource, describeSourceRef, type TextSource } from "./sources";

const memo: AudioSource = {
  kind: "audio",
  id: "memo" as SourceId,
  storageId: "storage-1",
  sampleRate: 48_000,
  lengthFrames: sampleFrame(48_000 * 125),
  mimeType: "audio/mp4",
  label: "voice memo",
  createdAt: 0,
};

const note: TextSource = {
  kind: "text",
  id: "note" as SourceId,
  text: "streetlights hummin' like they know my name\nand the rain don't stop",
  createdAt: 0,
};

describe("describeSourceRef", () => {
  it("labels an audio range with m:ss times", () => {
    const ref = {
      sourceId: memo.id,
      range: { start: sampleFrame(48_000 * 12), end: sampleFrame(48_000 * 31 + 47_999) },
    };
    expect(describeSourceRef(ref, memo)).toBe("voice memo 0:12-0:31");
  });

  it("rolls seconds over into minutes", () => {
    const ref = {
      sourceId: memo.id,
      range: { start: sampleFrame(48_000 * 59), end: sampleFrame(48_000 * 125) },
    };
    expect(describeSourceRef(ref, memo)).toBe("voice memo 0:59-2:05");
  });

  it("labels an audio ref without a range as the whole memo", () => {
    expect(describeSourceRef({ sourceId: memo.id }, memo)).toBe("voice memo");
  });

  it("quotes the referenced text, truncated on one line", () => {
    expect(
      describeSourceRef({ sourceId: note.id, range: { startChar: 0, endChar: 12 } }, note),
    ).toBe('text "streetlights"');
    expect(describeSourceRef({ sourceId: note.id }, note)).toBe(
      'text "streetlights hummin\' lik…"',
    );
  });
});
