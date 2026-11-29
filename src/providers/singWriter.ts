import { object } from "./interactions";

const endpoint = "https://api.openai.com/v1/responses";

export async function draftLyrics(
  vibe: string,
  key: string,
  record: (id: string) => Promise<unknown>,
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 2000)),
) {
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
  async function request(url: string, body?: object) {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok)
      throw new Error(`The lyric writer returned HTTP ${response.status}. Try again.`);
    return object(await response.json());
  }
  let result = await request(endpoint, {
    model: "gpt-6.2-sol",
    background: true,
    max_output_tokens: 1200,
    instructions:
      "Write an original singable lyric sheet for a roughly two-minute song from the author's vibe. Use concrete imagery, short lines, and a returning hook. Output only the complete lyrics as plain text with line breaks. No headings, stage directions, commentary, or questions.",
    input: vibe,
  });
  if (typeof result.id !== "string" || !result.id)
    throw new Error("The lyric writer returned no request ID. Try again.");
  const id = result.id;
  await record(id);
  const until = Date.now() + 80000;
  while (result.status === "queued" || result.status === "in_progress") {
    if (Date.now() >= until) throw new Error("The lyric writer took too long. Try again.");
    await wait();
    result = await request(`${endpoint}/${encodeURIComponent(id)}`);
  }
  if (result.status !== "completed")
    throw new Error("The lyric writer did not finish the draft. Try again.");
  const text = (Array.isArray(result.output) ? result.output : [])
    .flatMap((item) => {
      const message = object(item);
      return message.type === "message" && Array.isArray(message.content)
        ? message.content
            .map(object)
            .filter((b) => b.type === "output_text" && typeof b.text === "string")
            .map((b) => b.text)
        : [];
    })
    .join("\n")
    .trim();
  if (!text) throw new Error("The lyric writer returned no lyrics. Try another vibe.");
  return text;
}
