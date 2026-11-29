"use node";
import { v } from "convex/values";
import { createSongInteraction, parseTranscript } from "../src/providers/interactions";
import { proposeMaterial } from "../src/providers/sourcesCreative";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import type { WorkInput } from "./sourcesWork";

declare const process: { env: Record<string, string | undefined> };
declare const Buffer: { from(bytes: ArrayBuffer): { toString(encoding: "base64"): string } };

export const run = internalAction({
  args: { id: v.id("sourcesWork"), attempt: v.number() },
  handler: async (ctx, args): Promise<void> => {
    const job = await ctx.runMutation(internal.sourcesWork.begin, args);
    if (!job) return;
    const receipt = async (receipt: string) => {
      await ctx.runMutation(internal.sourcesWork.recordReceipt, { ...args, receipt });
    };
    try {
      const input: WorkInput = await ctx.runQuery(internal.sourcesWork.input, { id: args.id });
      if (input.mode === "transcribe") {
        const key = process.env.GEMINI_API_KEY;
        if (!key) throw new Error("Transcription is unavailable on this workspace.");
        if (!input.audio) throw new Error("Recording is missing.");
        const blob = await ctx.storage.get(input.audio.storageId);
        if (!blob) throw new Error("Recording is missing.");
        const json = await createSongInteraction(
          {
            model: "gemini-3.5-transcribe",
            input: [
              {
                type: "audio",
                data: Buffer.from(await blob.arrayBuffer()).toString("base64"),
                mime_type: input.audio.mimeType.split(";")[0],
              },
            ],
            generation_config: {
              transcription_config: {
                mode: { type: "verbatim", timestamp_granularities: ["word"] },
              },
            },
          },
          key,
          receipt,
        );
        await ctx.runMutation(internal.sourcesWork.finish, {
          ...args,
          words: parseTranscript(json),
        });
      } else {
        const key = process.env.OPENAI_API_KEY;
        if (!key) throw new Error("Text suggestions are unavailable on this workspace.");
        const proposal = await proposeMaterial({ ...input, mode: input.mode }, key, receipt);
        await ctx.runMutation(internal.sourcesWork.finish, {
          ...args,
          proposal: {
            lines: proposal.lines.map((l, i) => ({ ...l, id: `line-${i}` })),
            observations: proposal.observations.map((o, i) => ({ ...o, id: `observation-${i}` })),
          },
        });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The provider could not finish.";
      await ctx.runMutation(internal.sourcesWork.finish, {
        ...args,
        error: detail.replace(/HTTP (\d+):[\s\S]*/, "Provider returned HTTP $1.").slice(0, 300),
      });
    }
  },
});
