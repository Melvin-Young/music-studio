import { expect, test } from "vitest";
import type { LineId } from "./ids";
import { fromText } from "./lyrics";
import { singCues } from "./singCues";

test("karaoke follows the heard verse, repeated chorus and changed opening word", () => {
  let id = 0;
  const sheet = fromText(
    "turn the light on\ncarry me home\nstars shine",
    () => String(++id) as LineId,
  );
  const transcript = "leave the light on carry me home stars shine carry me home"
    .split(" ")
    .map((text, index) => ({ text, start: index + 4, end: index + 5 }));
  expect(singCues(sheet, transcript)).toEqual([
    { lineId: "1", start: 5 },
    { lineId: "2", start: 8 },
    { lineId: "3", start: 11 },
    { lineId: "2", start: 13 },
  ]);
  expect(singCues(sheet, [])).toEqual([]);
});
