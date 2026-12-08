import type { Meter } from "../../prosody/types.ts";
import type { AssistResult, ProsodyRequest, ProsodyResponse } from "../../workers/protocol.ts";

type Body = ProsodyRequest extends infer R
  ? R extends ProsodyRequest
    ? Omit<R, "id">
    : never
  : never;

let worker: Worker | null = null;
let nextId = 1;
let ready = false;
const pending = new Map<number, (response: ProsodyResponse) => void>();

function post(body: Body): Promise<ProsodyResponse> {
  if (worker === null) {
    worker = new Worker(new URL("../../workers/prosody.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<ProsodyResponse>) => {
      const response = event.data;
      if (response.kind !== "error") ready = true;
      pending.get(response.id)?.(response);
      pending.delete(response.id);
    });
  }
  const id = nextId++;
  const answered = new Promise<ProsodyResponse>((resolve) => pending.set(id, resolve));
  worker.postMessage({ ...body, id });
  return answered;
}

/** Starts loading the dictionary in the background; called on the first Lyrics visit. */
export function warmProsody() {
  if (worker === null) void post({ kind: "warm" });
}

export const prosodyReady = () => ready;

export async function assist(line: string, word: string, meter: Meter): Promise<AssistResult> {
  const response = await post({ kind: "assist", line, word, meter });
  switch (response.kind) {
    case "assist":
      return response.result;
    case "error":
      throw new Error(response.message);
    case "ready":
      throw new Error("prosody worker answered an assist request with ready");
    default: {
      const unreachable: never = response;
      return unreachable;
    }
  }
}
