import { afterEach, expect, test, vi } from "vitest";
import { createSongInteraction, parseTranscript } from "./interactions";

afterEach(() => vi.unstubAllGlobals());

test("commits the stream receipt before requesting the next chunk or stored result", async () => {
  let recorded = false;
  let calls = 0;
  const encoder = new TextEncoder();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (++calls > 1) {
        expect(recorded).toBe(true);
        return Response.json({ status: "completed" });
      }
      return new Response(
        new ReadableStream(
          {
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  'data: {"event_type":"interaction.created","interaction":{"id":"receipt"}}\n\n',
                ),
              );
            },
            pull(controller) {
              expect(recorded).toBe(true);
              controller.close();
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: { "content-type": "text/event-stream" } },
      );
    }),
  );
  await createSongInteraction({}, "synthetic", async (id) => {
    expect(id).toBe("receipt");
    recorded = true;
  });
  expect(calls).toBe(2);
});

test("a lost receipt never triggers another POST", async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError("network unavailable"));
  vi.stubGlobal("fetch", fetcher);
  await expect(createSongInteraction({}, "synthetic", async () => {})).rejects.toThrow(
    "network unavailable",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("missing or malformed timestamps are unavailable, never a lyric match", () => {
  expect(() => parseTranscript({ status: "completed", steps: [] })).toThrow("no timestamped words");
  expect(() =>
    parseTranscript({
      status: "completed",
      steps: [
        {
          content: [
            {
              annotations: [
                { type: "word_info", text: "moon", start_offset: "bad", end_offset: "1s" },
              ],
            },
          ],
        },
      ],
    }),
  ).toThrow("Invalid transcript timestamp");
});
