"use node";

import { buildLyriaRequest, describeLyriaError, sendLyriaRequest } from "../src/providers/lyria";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { vJobId } from "./validators";

// Convex exposes deployment env vars on process.env; this tsconfig carries no Node types.
declare const process: { env: Record<string, string | undefined> };

// Runs on Node: a WAV song arrives as tens of MB of base64, more than the default runtime's memory.
export const run = internalAction({
  args: { jobId: vJobId },
  handler: async (ctx, { jobId }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      await ctx.runMutation(internal.jobs.finish, {
        jobId,
        outcome: {
          kind: "fail",
          failure: {
            reason: "provider_unconfigured",
            detail: "GEMINI_API_KEY is not set on this Convex deployment",
          },
        },
      });
      return;
    }
    const input = await ctx.runMutation(internal.jobs.begin, { jobId });
    if (input === null) return;
    const response = await sendLyriaRequest(
      buildLyriaRequest({ lyrics: input.snapshot, direction: input.direction }),
      apiKey,
    );
    if (!response.ok) {
      await ctx.runMutation(internal.jobs.finish, {
        jobId,
        outcome: {
          kind: "fail",
          failure: { reason: "provider_error", detail: describeLyriaError(response.error) },
        },
      });
      return;
    }
    const { audioBase64, mimeType } = response.value;
    const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
    const resultStorageId = await ctx.storage.store(new Blob([bytes], { type: mimeType }));
    await ctx.runMutation(internal.jobs.finish, {
      jobId,
      outcome: { kind: "succeed", resultStorageId, resultMimeType: mimeType },
    });
  },
});
