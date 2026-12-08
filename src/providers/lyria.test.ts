import { describe, expect, test } from "vitest";
import type { LineId } from "../domain/ids";
import type { LyricLine, LyricSnapshot } from "../domain/lyrics";
import { buildLyriaRequest, parseLyriaResponse } from "./lyria";

const snapshot = (lines: [string, string | null][]): LyricSnapshot => {
  const built: LyricLine[] = lines.map(([text, sectionLabel], i) => ({
    id: `line-${i}` as LineId,
    text,
    locked: false,
    sourceRefs: [],
    sectionLabel,
  }));
  return {
    lines: Object.fromEntries(built.map((line) => [line.id, line])),
    order: built.map((line) => line.id),
  };
};

// Request and response bodies from docs/research/lyria-api.md sections 5 and 7.
const docSuccess = {
  id: "v1_INFERRED_ID",
  status: "completed",
  created: "2026-11-20T10:00:00Z",
  model: "lyria-3.5",
  object: "interaction",
  steps: [
    {
      type: "model_output",
      content: [
        {
          type: "text",
          text: "[Verse 1]\nWalking through the neon glow,\n...\n\n[Chorus]\nWe are the echoes in the night,\n...",
        },
        {
          type: "audio",
          data: "BASE64_ENCODED_AUDIO",
          mime_type: "audio/wav",
          sample_rate: 44100,
          channels: 2,
        },
      ],
    },
  ],
};

const docSafetyError = {
  error: {
    code: "safety",
    message:
      "Request blocked due to safety violations (harmful content). Please modify your input and retry.",
  },
};

describe("buildLyriaRequest", () => {
  test("sends the lyrics with section tags, the direction, and an MP3 response format", () => {
    const request = buildLyriaRequest({
      lyrics: snapshot([
        ["Walking through the neon glow,", "Verse 1"],
        ["city lights reflect below,", null],
        ["", null],
        ["We are the echoes in the night,", "Chorus"],
      ]),
      direction: " dreamy indie pop ",
      durationHintSeconds: 149.6,
    });

    // Exact headers also prove the request is safe to log: the API key is added only when sending.
    expect(request).toEqual({
      url: "https://generativelanguage.googleapis.com/v1beta/interactions",
      headers: { "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
      body: {
        model: "lyria-3.5",
        input:
          "Create a song that sings the following lyrics as written.\n" +
          "Direction: dreamy indie pop\n" +
          "Length: about 150 seconds.\n\n" +
          "[Verse 1]\nWalking through the neon glow,\ncity lights reflect below,\n\n" +
          "[Chorus]\nWe are the echoes in the night,",
        response_format: { type: "audio", mime_type: "audio/mp3" },
      },
    });
  });

  test("omits direction and length when none are given", () => {
    const request = buildLyriaRequest({ lyrics: snapshot([["la", null]]), direction: " " });
    expect(request.body.input).toBe(
      "Create a song that sings the following lyrics as written.\n\nla",
    );
  });
});

describe("parseLyriaResponse", () => {
  test("reads audio and lyrics from the documented success body", () => {
    expect(parseLyriaResponse(docSuccess)).toEqual({
      ok: true,
      value: {
        audioBase64: "BASE64_ENCODED_AUDIO",
        mimeType: "audio/wav",
        sampleRate: 44100,
        text: docSuccess.steps[0]?.content[0]?.text,
      },
    });
  });

  test("reports the documented safety block as a safety error", () => {
    expect(parseLyriaResponse(docSafetyError)).toEqual({
      ok: false,
      error: { kind: "safety-block", code: "safety", message: docSafetyError.error.message },
    });
  });

  test("reports other error envelopes as API errors", () => {
    expect(
      parseLyriaResponse({ error: { code: "rate_limit_exceeded", message: "slow down" } }),
    ).toEqual({
      ok: false,
      error: { kind: "api-error", code: "rate_limit_exceeded", message: "slow down" },
    });
  });

  test("a completed response without an audio block is missing audio", () => {
    const textOnly = {
      ...docSuccess,
      steps: [{ type: "model_output", content: [{ type: "text", text: "[Verse 1]\n..." }] }],
    };
    expect(parseLyriaResponse(textOnly)).toEqual({ ok: false, error: { kind: "missing-audio" } });
  });

  test("an unfinished interaction is not treated as a song", () => {
    expect(parseLyriaResponse({ ...docSuccess, status: "in_progress" })).toEqual({
      ok: false,
      error: { kind: "incomplete", status: "in_progress" },
    });
  });

  test("a body that is not an interaction is malformed", () => {
    expect(parseLyriaResponse("<html>Bad Gateway</html>")).toMatchObject({
      ok: false,
      error: { kind: "malformed" },
    });
  });
});
