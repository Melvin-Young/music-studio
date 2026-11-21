import type { LyricSnapshot } from "../domain/lyrics";
import { err, ok, type Result } from "../domain/result";

const LYRIA_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const LYRIA_API_REVISION = "2026-05-20";
const API_KEY_HEADER = "x-goog-api-key";
const REQUESTED_MIME_TYPE = "audio/wav";

export interface LyriaRequestInput {
  lyrics: LyricSnapshot;
  direction: string;
  durationHintSeconds?: number;
}

export interface LyriaRequestBody {
  model: "lyria-3.5";
  input: string;
  response_format: { type: "audio"; mime_type: typeof REQUESTED_MIME_TYPE };
}

/** Holds no credentials, so it is safe to log; `sendLyriaRequest` adds the API key. */
export interface LyriaRequest {
  url: string;
  headers: Record<string, string>;
  body: LyriaRequestBody;
}

export interface LyriaAudio {
  audioBase64: string;
  mimeType: string;
  sampleRate?: number;
  /** Lyrics and song structure the model reports alongside the audio. */
  text?: string;
}

const SAFETY_CODES = [
  "safety",
  "jailbreak",
  "prohibited_content",
  "blocklist",
  "recitation",
  "language",
  "spii",
] as const;
export type SafetyCode = (typeof SAFETY_CODES)[number];

export type LyriaError =
  | { kind: "safety-block"; code: SafetyCode; message: string }
  | { kind: "api-error"; code: string; message: string }
  | { kind: "incomplete"; status: string }
  | { kind: "missing-audio" }
  | { kind: "malformed"; detail: string }
  | { kind: "transport"; detail: string };

/** One `[Label]` tag per labelled line, a blank line between sections, blank lyric lines dropped. */
function lyricsWithSectionTags(snapshot: LyricSnapshot): string {
  const out: string[] = [];
  for (const id of snapshot.order) {
    const line = snapshot.lines[id];
    if (!line) continue;
    if (line.sectionLabel !== null) {
      if (out.length > 0) out.push("");
      out.push(`[${line.sectionLabel.replace(/[[\]]/g, "").trim()}]`);
    }
    if (line.text.trim() !== "") out.push(line.text);
  }
  return out.join("\n");
}

export function buildLyriaRequest(input: LyriaRequestInput): LyriaRequest {
  const direction = input.direction.trim();
  const preamble = [
    "Create a song that sings the following lyrics as written.",
    ...(direction === "" ? [] : [`Direction: ${direction}`]),
    ...(input.durationHintSeconds === undefined
      ? []
      : [`Length: about ${Math.round(input.durationHintSeconds)} seconds.`]),
  ];
  return {
    url: LYRIA_URL,
    headers: { "Content-Type": "application/json", "Api-Revision": LYRIA_API_REVISION },
    body: {
      model: "lyria-3.5",
      input: `${preamble.join("\n")}\n\n${lyricsWithSectionTags(input.lyrics)}`,
      response_format: { type: "audio", mime_type: REQUESTED_MIME_TYPE },
    },
  };
}

const isSafetyCode = (code: string): code is SafetyCode =>
  (SAFETY_CODES as readonly string[]).includes(code);

function parseErrorEnvelope(error: unknown): LyriaError {
  if (
    typeof error !== "object" ||
    error === null ||
    !("code" in error) ||
    typeof error.code !== "string"
  ) {
    return { kind: "malformed", detail: "error envelope without a code" };
  }
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return isSafetyCode(error.code)
    ? { kind: "safety-block", code: error.code, message }
    : { kind: "api-error", code: error.code, message };
}

/** Parses a synchronous `interactions.create` response body, success or error envelope. */
export function parseLyriaResponse(json: unknown): Result<LyriaAudio, LyriaError> {
  if (typeof json !== "object" || json === null) {
    return err({ kind: "malformed", detail: "response is not an object" });
  }
  if ("error" in json) return err(parseErrorEnvelope(json.error));
  if (!("status" in json) || typeof json.status !== "string") {
    return err({ kind: "malformed", detail: "missing status" });
  }
  if (json.status !== "completed") return err({ kind: "incomplete", status: json.status });
  if (!("steps" in json) || !Array.isArray(json.steps)) {
    return err({ kind: "malformed", detail: "missing steps" });
  }

  const steps: unknown[] = json.steps;
  const blocks = steps.flatMap((step): unknown[] =>
    typeof step === "object" &&
    step !== null &&
    "type" in step &&
    step.type === "model_output" &&
    "content" in step &&
    Array.isArray(step.content)
      ? step.content
      : [],
  );
  const texts: string[] = [];
  let audio: LyriaAudio | undefined;
  for (const block of blocks) {
    if (typeof block !== "object" || block === null || !("type" in block)) continue;
    if (block.type === "text" && "text" in block && typeof block.text === "string") {
      texts.push(block.text);
    }
    // The last audio block is the song, matching the SDK's `output_audio`.
    if (block.type === "audio" && "data" in block && typeof block.data === "string") {
      audio = {
        audioBase64: block.data,
        // Docs list mime_type on every audio block; if it is ever omitted, the bytes are what we asked for.
        mimeType:
          "mime_type" in block && typeof block.mime_type === "string"
            ? block.mime_type
            : REQUESTED_MIME_TYPE,
        ...("sample_rate" in block && typeof block.sample_rate === "number"
          ? { sampleRate: block.sample_rate }
          : {}),
      };
    }
  }
  if (audio === undefined || audio.audioBase64 === "") return err({ kind: "missing-audio" });
  return ok(texts.length > 0 ? { ...audio, text: texts.join("\n") } : audio);
}

export async function sendLyriaRequest(
  request: LyriaRequest,
  apiKey: string,
): Promise<Result<LyriaAudio, LyriaError>> {
  let response: Response;
  try {
    response = await fetch(request.url, {
      method: "POST",
      headers: { ...request.headers, [API_KEY_HEADER]: apiKey },
      body: JSON.stringify(request.body),
    });
  } catch (cause) {
    return err({ kind: "transport", detail: String(cause) });
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return err({ kind: "transport", detail: `HTTP ${response.status} with a non-JSON body` });
  }
  return parseLyriaResponse(json);
}

export function describeLyriaError(error: LyriaError): string {
  switch (error.kind) {
    case "safety-block":
      return `blocked by provider safety filter (${error.code}): ${error.message}`;
    case "api-error":
      return `provider error ${error.code}: ${error.message}`;
    case "incomplete":
      return `provider returned status ${error.status}`;
    case "missing-audio":
      return "provider response contained no audio";
    case "malformed":
      return `malformed provider response: ${error.detail}`;
    case "transport":
      return `could not reach provider: ${error.detail}`;
    default: {
      const unreachable: never = error;
      return unreachable;
    }
  }
}
