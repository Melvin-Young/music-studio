import type { TranscriptWord } from "../domain/lyricMatch";

export const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const headers = (key: string) => ({
  "Content-Type": "application/json",
  "Api-Revision": "2026-05-20",
  "x-goog-api-key": key,
});

export function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

async function responseJson(response: Response): Promise<unknown> {
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${body}`);
  return JSON.parse(body);
}

export const getInteraction = (id: string, key: string): Promise<unknown> =>
  fetch(`${INTERACTIONS_URL}/${encodeURIComponent(id)}`, {
    headers: headers(key),
    signal: AbortSignal.timeout(60_000),
  }).then(responseJson);

/** Do not retry POST. An absent receipt after a network error may still mean a paid render. */
export async function createSongInteraction(
  body: unknown,
  key: string,
  recordId: (id: string) => Promise<void>,
): Promise<unknown> {
  const response = await fetch(INTERACTIONS_URL, {
    method: "POST",
    headers: headers(key),
    body: JSON.stringify({ ...object(body), stream: true, store: true }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) return responseJson(response);
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    // Persist a unary receipt too, but never assume background support for Lyria.
    const result = await responseJson(response);
    const id = object(result).id;
    if (typeof id !== "string")
      throw new Error("Provider returned no interaction ID; submission will not be repeated");
    await recordId(id);
    return result;
  }
  if (!response.body) throw new Error("Empty interaction stream");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let id: string | undefined;
  try {
    while (true) {
      const chunk = await reader.read();
      pending += decoder.decode(chunk.value, { stream: !chunk.done }).replaceAll("\r\n", "\n");
      let boundary = pending.indexOf("\n\n");
      while (boundary >= 0) {
        const frame = pending.slice(0, boundary);
        pending = pending.slice(boundary + 2);
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data && data !== "[DONE]") {
          const event = object(JSON.parse(data));
          if (event.event_type === "error")
            throw new Error(`Provider stream error: ${JSON.stringify(event.error)}`);
          const receipt = object(event.interaction).id;
          if (!id && typeof receipt === "string") {
            await recordId(receipt);
            id = receipt;
          }
        }
        boundary = pending.indexOf("\n\n");
      }
      if (chunk.done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  if (!id) throw new Error("Stream ended without interaction ID; submission will not be repeated");
  // Read the canonical stored result rather than joining potentially interleaved audio deltas.
  return getInteraction(id, key);
}

function seconds(value: unknown): number {
  const result =
    typeof value === "string" && /^\d+(?:\.\d+)?s$/.test(value)
      ? Number(value.slice(0, -1))
      : value;
  if (typeof result !== "number" || !Number.isFinite(result) || result < 0)
    throw new Error("Invalid transcript timestamp");
  return result;
}

export function parseTranscript(json: unknown): TranscriptWord[] {
  const interaction = object(json);
  if (interaction.status !== "completed") throw new Error("Transcription did not complete");
  const words: TranscriptWord[] = [];
  for (const step of Array.isArray(interaction.steps) ? interaction.steps : []) {
    const content = object(step).content;
    for (const block of Array.isArray(content) ? content : []) {
      const annotations = object(block).annotations;
      for (const raw of Array.isArray(annotations) ? annotations : []) {
        const word = object(raw);
        if (word.type !== "word_info") continue;
        if (typeof word.text !== "string" || !word.text.trim())
          throw new Error("Invalid transcript word");
        const start = seconds(word.start_offset);
        const end = seconds(word.end_offset);
        if (end < start || start < (words.at(-1)?.start ?? 0))
          throw new Error("Invalid transcript word order");
        words.push({ text: word.text, start, end });
      }
    }
  }
  if (words.length === 0) throw new Error("Transcription returned no timestamped words");
  return words;
}

export async function transcribeSong(
  audioBase64: string,
  mimeType: string,
  key: string,
  recordReceipt?: (id: string) => Promise<void>,
): Promise<TranscriptWord[]> {
  const response = await fetch(INTERACTIONS_URL, {
    method: "POST",
    headers: headers(key),
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model: "gemini-3.5-transcribe",
      input: [{ type: "audio", data: audioBase64, mime_type: mimeType }],
      generation_config: {
        transcription_config: { mode: { type: "verbatim", timestamp_granularities: ["word"] } },
      },
    }),
  });
  const json = await responseJson(response);
  const id = object(json).id;
  if (typeof id === "string" && recordReceipt) await recordReceipt(id);
  return parseTranscript(json);
}
