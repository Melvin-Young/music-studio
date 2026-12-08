import { expect, test, vi } from "vitest";
import type { SourceId } from "../domain/ids";
import { proposeMaterial } from "./sourcesCreative";

const input = {
  mode: "organize" as const,
  locked: ["Always here"],
  currentLyrics: ["Always here"],
  passages: [
    { ref: { sourceId: "note" as SourceId, range: { startChar: 0, endChar: 6 } }, text: "A rail" },
  ],
};
test("saves the background receipt before waiting, checks schema and resolves numbered citations", async () => {
  const events: string[] = [];
  const request: typeof fetch = async (_url, init) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      expect(body.model).toBe("gpt-6.2-sol");
      expect(body.text.format.strict).toBe(true);
      expect(body.background).toBe(true);
      return Response.json({ id: "response", status: "queued" });
    }
    events.push("retrieve");
    return Response.json({
      status: "completed",
      output: [
        {
          content: [
            {
              type: "output_text",
              text: JSON.stringify({
                lines: [{ text: "A rail", passages: [0], origin: "quoted" }],
                observations: [],
              }),
            },
          ],
        },
      ],
    });
  };
  const result = await proposeMaterial(
    input,
    "fake",
    async (id) => {
      events.push(id);
    },
    request,
    async () => {
      events.push("wait");
    },
  );
  expect(events).toEqual(["response", "wait", "retrieve"]);
  expect(result.lines[0]?.sourceRefs).toEqual([input.passages[0]?.ref]);
});
test("an unavailable provider returns an actionable failure", async () => {
  await expect(
    proposeMaterial(input, "fake", vi.fn(), async () => new Response(null, { status: 503 })),
  ).rejects.toThrow("HTTP 503");
});
