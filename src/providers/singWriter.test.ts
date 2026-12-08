import { afterEach, expect, test, vi } from "vitest";
import { draftLyrics } from "./singWriter";

afterEach(() => vi.unstubAllGlobals());
test("saves the response ID before waiting and accepts only complete lyrics", async () => {
  const order: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      order.push(init.method ?? "");
      if (init.method === "POST") {
        expect(JSON.parse(String(init.body))).toMatchObject({
          input: "vibe",
          model: "gpt-6.2-sol",
          background: true,
        });
        return Response.json({ id: "synthetic", status: "queued" });
      }
      return Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: "First\nLast" }] }],
      });
    }),
  );
  expect(
    await draftLyrics(
      "vibe",
      "fake",
      async (id) => order.push(id),
      async () => {
        order.push("wait");
      },
    ),
  ).toBe("First\nLast");
  expect(order).toEqual(["POST", "synthetic", "wait", "GET"]);
});
test("an incomplete response cannot be mistaken for a usable draft", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      id: "synthetic",
      status: "incomplete",
      output: [{ type: "message", content: [{ type: "output_text", text: "cut off" }] }],
    }),
  );
  await expect(draftLyrics("vibe", "fake", async () => {})).rejects.toThrow("did not finish");
});
