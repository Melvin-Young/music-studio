import { defineTable } from "convex/server";
import { v } from "convex/values";
import { vLyricVersionId, vProjectId, vSourceRef } from "./validators";

export const mode = v.union(
  v.literal("organize"),
  v.literal("finish"),
  v.literal("alternative"),
  v.literal("direction"),
  v.literal("words"),
  v.literal("transcribe"),
);
export const proposal = v.object({
  lines: v.array(
    v.object({
      text: v.string(),
      origin: v.union(v.literal("quoted"), v.literal("rearranged"), v.literal("invented")),
      id: v.optional(v.string()),
      sourceRefs: v.array(vSourceRef),
    }),
  ),
  observations: v.array(
    v.object({
      category: v.union(v.literal("style"), v.literal("instrumentation"), v.literal("arrangement")),
      text: v.string(),
      id: v.optional(v.string()),
      sourceRefs: v.array(vSourceRef),
    }),
  ),
});
export const words = v.array(v.object({ text: v.string(), start: v.number(), end: v.number() }));
export const sourcesWork = defineTable({
  projectId: vProjectId,
  mode,
  selection: v.array(vSourceRef),
  base: v.optional(vLyricVersionId),
  status: v.union(
    v.literal("queued"),
    v.literal("running"),
    v.literal("ready"),
    v.literal("failed"),
  ),
  receipt: v.optional(v.string()),
  earlierReceipts: v.optional(v.array(v.string())),
  error: v.optional(v.string()),
  words: v.optional(words),
  proposal: v.optional(proposal),
  accepted: v.optional(v.array(v.number())),
  attempt: v.number(),
  started: v.number(),
  finished: v.optional(v.number()),
}).index("by_project", ["projectId"]);
