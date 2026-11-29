"use node";

import { v } from "convex/values";
import { draftLyrics } from "../src/providers/singWriter";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

declare const process: { env: Record<string, string | undefined> };

export const run = internalAction({
  args: { id: v.id("singDrafts"), vibe: v.string() },
  handler: async (ctx, { id, vibe }) => {
    try {
      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new Error("The lyric writer is disconnected. Reconnect it and try again.");
      const text = await draftLyrics(vibe, key, (responseId) =>
        ctx.runMutation(internal.sing.update, { id, responseId }),
      );
      await ctx.runMutation(internal.sing.update, { id, text });
    } catch (error) {
      await ctx.runMutation(internal.sing.update, {
        id,
        error: error instanceof Error ? error.message : "The lyric writer stopped. Try again.",
      });
    }
  },
});
