import { ConvexError, v } from "convex/values";
import type { LineId, LyricVersionId } from "../src/domain/ids";
import { fromText } from "../src/domain/lyrics";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { findLyricVersion, loadProject, mintId } from "./model";
import { vLyricVersionId, vProjectId } from "./validators";

export const status = query({
  args: { projectId: vProjectId },
  handler: async (ctx, { projectId }) => {
    const project = await loadProject(ctx, projectId);
    const draft = await ctx.db
      .query("singDrafts")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .order("desc")
      .first();
    const budget = await ctx.db
      .query("generationBudget")
      .withIndex("by_name", (q) => q.eq("name", "lyria"))
      .unique();
    const used =
      budget?.reserved ??
      (await ctx.db.query("jobs").collect()).reduce((n, j) => n + j.attempts, 0);
    return {
      remaining: Math.max(0, 300 - used),
      currentJobId: project.currentJobId ?? null,
      draft,
    };
  },
});

export const propose = mutation({
  args: { projectId: vProjectId, vibe: v.string(), direction: v.optional(v.string()) },
  handler: async (ctx, { projectId, vibe, direction }) => {
    await loadProject(ctx, projectId);
    const prompt = [vibe, direction?.trim()].filter(Boolean).join("\n");
    if (!vibe.trim() || prompt.length > 4000)
      throw new ConvexError("Describe the vibe in 1 to 4,000 characters.");
    const latest = await ctx.db
      .query("singDrafts")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .order("desc")
      .first();
    if (latest?.state === "pending") return latest._id;
    const id = await ctx.db.insert("singDrafts", { projectId, vibe, state: "pending" });
    await ctx.scheduler.runAfter(0, internal.singWriter.run, { id, vibe: prompt });
    await ctx.scheduler.runAfter(120000, internal.sing.update, {
      id,
      error: "The draft timed out. Try again.",
    });
    return id;
  },
});

export const update = internalMutation({
  args: {
    id: v.id("singDrafts"),
    responseId: v.optional(v.string()),
    text: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...patch }) => {
    const draft = await ctx.db.get(id);
    if (draft?.state !== "pending") return;
    await ctx.db.patch(id, {
      ...patch,
      state: patch.error ? "failed" : patch.text ? "ready" : "pending",
    });
  },
});

export const accept = mutation({
  args: {
    projectId: vProjectId,
    id: v.id("singDrafts"),
    expectedHead: vLyricVersionId,
    text: v.string(),
  },
  handler: async (ctx, { projectId, id, expectedHead, text }) => {
    const draft = await ctx.db.get(id);
    if (draft?.projectId !== projectId || draft.state !== "ready" || !text.trim())
      throw new ConvexError("Choose a complete draft first.");
    const project = await loadProject(ctx, projectId);
    if (project.headLyricVersionId !== expectedHead)
      throw new ConvexError("Your lyrics changed. Review the current sheet before accepting.");
    const head = await findLyricVersion(ctx, projectId, expectedHead);
    if (!head) throw new Error("Missing lyric version");
    const snapshot = fromText(text, () => mintId<LineId>());
    // With locked material, keep its context and append the new lyrics as promised in the editor.
    if (Object.values(head.snapshot.lines).some((line) => line.locked)) {
      snapshot.order.unshift(...head.snapshot.order);
      Object.assign(snapshot.lines, head.snapshot.lines);
    }
    const versionId = mintId<LyricVersionId>();
    const now = Date.now();
    await ctx.db.insert("lyricVersions", {
      projectId,
      id: versionId,
      parentId: expectedHead,
      createdAt: now,
      snapshot,
      reason: { kind: "insert-suggestion", suggestionKind: "vibe draft" },
    });
    await ctx.db.patch(project._id, { headLyricVersionId: versionId, updatedAt: now });
    await ctx.db.patch(id, { state: "accepted", acceptedVersionId: versionId });
    return versionId;
  },
});
