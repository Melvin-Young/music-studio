"use node";

import { type LyricMatch, matchLyrics } from "../src/domain/lyricMatch";
import {
  createSongInteraction,
  getInteraction,
  object,
  transcribeSong,
} from "../src/providers/interactions";
import { buildLyriaRequest, describeLyriaError, parseLyriaResponse } from "../src/providers/lyria";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { vJobId } from "./validators";

declare const process: { env: Record<string, string | undefined> };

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
    if (!input) return;
    let interactionId = input.interactionId;
    try {
      const json = interactionId
        ? await getInteraction(interactionId, apiKey)
        : await createSongInteraction(
            buildLyriaRequest({
              lyrics: input.snapshot,
              direction: input.direction,
              durationHintSeconds: 120,
            }).body,
            apiKey,
            async (id) => {
              await ctx.runMutation(internal.jobs.recordInteraction, { jobId, interactionId: id });
              interactionId = id;
            },
          );
      if (object(json).status === "in_progress") {
        await ctx.scheduler.runAfter(5000, internal.generation.run, { jobId });
        return;
      }
      const response = parseLyriaResponse(json);
      if (!response.ok) throw new Error(describeLyriaError(response.error));
      const { audioBase64, mimeType } = response.value;
      if (mimeType !== "audio/mp3" && mimeType !== "audio/mpeg")
        throw new Error(`Expected MP3, received ${mimeType}`);
      const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
      const resultStorageId = await ctx.storage.store(new Blob([bytes], { type: mimeType }));
      let match: LyricMatch;
      try {
        const startedAt = Date.now();
        match = matchLyrics(
          input.snapshot,
          await transcribeSong(audioBase64, mimeType, apiKey, async (interactionId) => {
            await ctx.runMutation(internal.jobs.recordTranscription, {
              jobId,
              interactionId,
              startedAt,
              finishedAt: Date.now(),
            });
          }),
        );
      } catch (error) {
        match = {
          status: "unavailable",
          words: [],
          extra: [],
          transcript: [],
          lockedMismatch: false,
          detail: (error instanceof Error ? error.message : String(error)).replaceAll(
            apiKey,
            "[redacted]",
          ),
        };
      }
      await ctx.runMutation(internal.jobs.finish, {
        jobId,
        outcome: {
          kind: "succeed",
          resultStorageId,
          resultMimeType: mimeType,
          match,
        },
      });
    } catch (error) {
      if (
        interactionId &&
        (error instanceof TypeError ||
          (error instanceof Error && /timeout|abort/i.test(error.name)))
      ) {
        await ctx.scheduler.runAfter(5000, internal.generation.run, { jobId });
        return;
      }
      await ctx.runMutation(internal.jobs.finish, {
        jobId,
        outcome: {
          kind: "fail",
          failure: {
            reason: "provider_error",
            detail: (error instanceof Error ? error.message : String(error)).replaceAll(
              apiKey,
              "[redacted]",
            ),
          },
        },
      });
    }
  },
});
