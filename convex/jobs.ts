import { ConvexError, v } from "convex/values";
import type { JobId, LyricVersionId } from "../src/domain/ids";
import {
  type GenerationJob,
  type IllegalTransition,
  JOB_DEADLINE_MS,
  type JobEvent,
  queuedJob,
  transition,
} from "../src/domain/jobs";
import { err, ok, type Result } from "../src/domain/result";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, mutation, query } from "./_generated/server";
import { findLyricVersion, loadProject, mintId, toJob } from "./model";
import { vJobFailure, vJobId, vLyricVersionId, vProjectId } from "./validators";

export type SubmitError = { kind: "lyric-version-not-found"; lyricVersionId: LyricVersionId };

declare const process: { env: Record<string, string | undefined> };

/** Mirrors the check `generation.run` makes, so the UI can say so before a futile submit. */
export const providerStatus = query({
  args: {},
  handler: async (): Promise<{ configured: boolean }> => ({
    configured: Boolean(process.env.GEMINI_API_KEY),
  }),
});

async function applyEvent(
  ctx: MutationCtx,
  jobId: JobId,
  event: JobEvent<Id<"_storage">>,
): Promise<Result<GenerationJob<Id<"_storage">>, IllegalTransition>> {
  const doc = await ctx.db
    .query("jobs")
    .withIndex("by_job", (q) => q.eq("id", jobId))
    .unique();
  if (doc === null) throw new ConvexError({ kind: "job-not-found", jobId });
  const next = transition(toJob(doc), event);
  if (next.ok) await ctx.db.replace("jobs", doc._id, next.value);
  return next;
}

/** Queues generated singing for one saved lyric version; the outcome lands on the job row. */
export const submit = mutation({
  args: { projectId: vProjectId, lyricVersionId: vLyricVersionId, direction: v.string() },
  handler: async (
    ctx,
    { projectId, lyricVersionId, direction },
  ): Promise<Result<JobId, SubmitError>> => {
    await loadProject(ctx, projectId);
    if ((await findLyricVersion(ctx, projectId, lyricVersionId)) === null) {
      return err({ kind: "lyric-version-not-found", lyricVersionId });
    }
    const job = queuedJob({
      id: mintId<JobId>(),
      projectId,
      lyricVersionId,
      direction,
      createdAt: Date.now(),
    });
    await ctx.db.insert("jobs", job);
    await ctx.scheduler.runAfter(0, internal.generation.run, { jobId: job.id });
    await ctx.scheduler.runAt(job.deadlineAt, internal.jobs.expire, { jobId: job.id });
    return ok(job.id);
  },
});

export const cancel = mutation({
  args: { jobId: vJobId },
  handler: async (ctx, { jobId }): Promise<Result<null, IllegalTransition>> => {
    const cancelled = await applyEvent(ctx, jobId, { kind: "cancel" });
    return cancelled.ok ? ok(null) : cancelled;
  },
});

/** Moves the job to running and hands the action its inputs, or null if it was cancelled or timed out. */
export const begin = internalMutation({
  args: { jobId: vJobId },
  handler: async (ctx, { jobId }) => {
    const started = await applyEvent(ctx, jobId, { kind: "start" });
    if (!started.ok) return null;
    const { projectId, lyricVersionId, direction } = started.value;
    const version = await findLyricVersion(ctx, projectId, lyricVersionId);
    if (version === null) throw new Error(`job ${jobId} names missing version ${lyricVersionId}`);
    return { snapshot: version.snapshot, direction };
  },
});

export const finish = internalMutation({
  args: {
    jobId: vJobId,
    outcome: v.union(
      v.object({
        kind: v.literal("succeed"),
        resultStorageId: v.id("_storage"),
        resultMimeType: v.string(),
      }),
      v.object({ kind: v.literal("fail"), failure: vJobFailure }),
    ),
  },
  handler: async (ctx, { jobId, outcome }) => {
    const finished = await applyEvent(ctx, jobId, outcome);
    // The job was cancelled or timed out while the provider ran; its audio has no owner.
    if (!finished.ok && outcome.kind === "succeed")
      await ctx.storage.delete(outcome.resultStorageId);
  },
});

/** Scheduled at the deadline; a job that already finished rejects the event and stays as it is. */
export const expire = internalMutation({
  args: { jobId: vJobId },
  handler: async (ctx, { jobId }) => {
    await applyEvent(ctx, jobId, {
      kind: "fail",
      failure: { reason: "timeout", detail: `no result within ${JOB_DEADLINE_MS / 1000} s` },
    });
  },
});
