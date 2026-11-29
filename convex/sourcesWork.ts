import { type Infer, v } from "convex/values";
import { type ProjectId, type SourceId, sampleFrame } from "../src/domain/ids";
import { audioPassages, type Passage, textPassages } from "../src/domain/sourcesMaterial";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { findLyricVersion, loadProject } from "./model";
import { mode, proposal, words } from "./sourcesWorkSchema";
import { vLyricVersionId, vProjectId, vSourceRef } from "./validators";

const listFor = (ctx: Pick<QueryCtx, "db">, projectId: ProjectId) =>
  ctx.db
    .query("sourcesWork")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
export const list = query({
  args: { projectId: vProjectId },
  handler: (ctx, { projectId }) => listFor(ctx, projectId),
});

const schedule = async (ctx: MutationCtx, id: Id<"sourcesWork">, attempt: number) => {
  await ctx.scheduler.runAfter(0, internal.sourcesProvider.run, { id, attempt });
  await ctx.scheduler.runAfter(8 * 60_000, internal.sourcesWork.expire, { id, attempt });
};
export async function queueTranscript(ctx: MutationCtx, projectId: ProjectId, sourceId: SourceId) {
  const id = await ctx.db.insert("sourcesWork", {
    projectId,
    selection: [{ sourceId }],
    mode: "transcribe",
    status: "queued",
    attempt: 1,
    started: Date.now(),
  });
  await schedule(ctx, id, 1);
  return id;
}

const getSource = (ctx: Pick<QueryCtx, "db">, projectId: ProjectId, sourceId: SourceId) =>
  ctx.db
    .query("sources")
    .withIndex("by_project_source", (q) => q.eq("projectId", projectId).eq("id", sourceId))
    .unique();

export const submit = mutation({
  args: {
    projectId: vProjectId,
    mode,
    selection: v.array(vSourceRef),
    base: v.optional(vLyricVersionId),
  },
  handler: async (ctx, { projectId, mode, selection, base }): Promise<Id<"sourcesWork">> => {
    const project = await loadProject(ctx, projectId);
    const first = selection[0];
    if (!first || new Set(selection.map((s) => s.sourceId)).size !== selection.length)
      throw new Error("Choose distinct sources.");
    for (const ref of selection) {
      const source = await getSource(ctx, projectId, ref.sourceId);
      if (!source) throw new Error("Source is no longer available.");
      if (
        ref.range &&
        !(
          source.kind === "audio" &&
          "start" in ref.range &&
          Number.isSafeInteger(ref.range.start) &&
          Number.isSafeInteger(ref.range.end) &&
          ref.range.start >= 0 &&
          ref.range.end > ref.range.start &&
          ref.range.end <= source.lengthFrames
        )
      )
        throw new Error("Invalid source range.");
      if (
        (mode === "direction" || mode === "words" || mode === "transcribe") &&
        (source.kind !== "audio" || selection.length !== 1)
      )
        throw new Error("Choose one recording.");
    }
    const jobs = await listFor(ctx, projectId);
    if (mode === "transcribe") {
      const sourceId = first.sourceId;
      const existing = jobs.find((w) => w.mode === mode && w.selection[0]?.sourceId === sourceId);
      return existing?._id ?? (await queueTranscript(ctx, projectId, sourceId));
    }
    if (base !== project.headLyricVersionId)
      throw new Error("Wait for the latest lyrics to save, then try again.");
    const same = jobs.find(
      (w) =>
        w.mode === mode &&
        w.base === base &&
        w.status !== "failed" &&
        JSON.stringify(w.selection) === JSON.stringify(selection),
    );
    if (same) return same._id;
    const id = await ctx.db.insert("sourcesWork", {
      projectId,
      selection,
      mode,
      base,
      status: "queued",
      attempt: 1,
      started: Date.now(),
    });
    await schedule(ctx, id, 1);
    return id;
  },
});

const ids = { id: v.id("sourcesWork"), attempt: v.number() };
export const retry = mutation({
  args: { id: v.id("sourcesWork") },
  handler: async (ctx, { id }) => {
    const job = await ctx.db.get(id);
    if (job?.status !== "failed") return;
    const attempt = job.attempt + 1;
    await ctx.db.patch(id, {
      attempt,
      status: "queued",
      started: Date.now(),
      error: undefined,
      finished: undefined,
      earlierReceipts: job.receipt
        ? [...(job.earlierReceipts ?? []), job.receipt]
        : job.earlierReceipts,
      receipt: undefined,
    });
    await schedule(ctx, id, attempt);
  },
});
export const acceptObservation = mutation({
  args: { id: v.id("sourcesWork"), index: v.number() },
  handler: async (ctx, { id, index }) => {
    const job = await ctx.db.get(id);
    if (!Number.isSafeInteger(index) || !job?.proposal?.observations[index])
      throw new Error("Production note is missing.");
    await ctx.db.patch(id, { accepted: [...new Set([...(job.accepted ?? []), index])] });
  },
});

export const begin = internalMutation({
  args: ids,
  handler: async (ctx, { id, attempt }) => {
    const job = await ctx.db.get(id);
    if (job?.status !== "queued" || job.attempt !== attempt) return null;
    await ctx.db.patch(id, { status: "running" });
    return job;
  },
});
export const recordReceipt = internalMutation({
  args: { ...ids, receipt: v.string() },
  handler: async (ctx, { id, attempt, receipt }) => {
    const job = await ctx.db.get(id);
    if (job?.attempt === attempt && job.status === "running") await ctx.db.patch(id, { receipt });
  },
});
export const finish = internalMutation({
  args: {
    ...ids,
    error: v.optional(v.string()),
    words: v.optional(words),
    proposal: v.optional(proposal),
  },
  handler: async (ctx, { id, attempt, ...out }) => {
    const job = await ctx.db.get(id);
    if (job?.attempt === attempt && job.status === "running")
      await ctx.db.patch(id, {
        ...out,
        status: out.error ? "failed" : "ready",
        finished: Date.now(),
      });
  },
});
export const expire = internalMutation({
  args: ids,
  handler: async (ctx, { id, attempt }) => {
    const job = await ctx.db.get(id);
    if (job?.attempt === attempt && (job.status === "running" || job.status === "queued"))
      await ctx.db.patch(id, {
        status: "failed",
        error: "The provider took too long. Your material is saved.",
        finished: Date.now(),
      });
  },
});

export interface WorkInput {
  audio?: Extract<Doc<"sources">, { kind: "audio" }>;
  passages: Passage[];
  locked: string[];
  currentLyrics: string[];
  mode: Infer<typeof mode>;
}
export const input = internalQuery({
  args: { id: v.id("sourcesWork") },
  handler: async (ctx, { id }): Promise<WorkInput> => {
    const job = await ctx.db.get(id);
    if (!job) throw new Error("Request is missing.");
    const jobs = await listFor(ctx, job.projectId);
    const passages: Passage[] = [];
    for (const ref of job.selection) {
      const s = await getSource(ctx, job.projectId, ref.sourceId);
      if (!s) throw new Error("Source is missing.");
      if (s.kind === "text") passages.push(...textPassages(s));
      else {
        if (job.mode === "transcribe")
          return { audio: s, passages, locked: [], currentLyrics: [], mode: job.mode };
        const transcript = jobs.find(
          (w) => w.mode === "transcribe" && w.selection[0]?.sourceId === s.id,
        )?.words;
        if (!transcript) throw new Error("A selected recording needs a transcript first.");
        const range =
          ref.range && "start" in ref.range
            ? ref.range
            : { start: sampleFrame(0), end: s.lengthFrames };
        const part = audioPassages(s, range, transcript);
        if (!part.length) throw new Error("No words in the selected range.");
        passages.push(...part);
      }
    }
    const version = job.base ? await findLyricVersion(ctx, job.projectId, job.base) : null;
    const sheet = version?.snapshot.order.flatMap((id) => version.snapshot.lines[id] ?? []) ?? [];
    return {
      passages,
      locked: sheet.filter((l) => l.locked).map((l) => l.text),
      currentLyrics: sheet.map((l) => l.text),
      mode: job.mode,
    };
  },
});
