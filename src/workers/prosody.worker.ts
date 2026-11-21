import { loadCmuDict } from "../prosody/load.ts";
import { createProsody } from "../prosody/prosody.ts";
import type { ProsodyRequest, ProsodyResponse } from "./protocol.ts";

const RHYMES_PER_GROUP = 12;

const prosody = loadCmuDict().then(createProsody);

const reply = (message: ProsodyResponse) => postMessage(message);

addEventListener("message", async (event: MessageEvent<ProsodyRequest>) => {
  const request = event.data;
  try {
    const engine = await prosody;
    switch (request.kind) {
      case "warm":
        return reply({ id: request.id, kind: "ready" });
      case "assist":
        return reply({
          id: request.id,
          kind: "assist",
          result: {
            line: engine.analyzeLine(request.line),
            rhymes: engine.rhymes(request.word, { limit: RHYMES_PER_GROUP }),
            deliveries: engine.deliveries(request.line, request.meter).slice(0, 4),
          },
        });
      default: {
        const unreachable: never = request;
        return unreachable;
      }
    }
  } catch (error) {
    reply({
      id: request.id,
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
