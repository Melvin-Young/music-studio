import { ConvexError, v } from "convex/values";
import type { JobId, LyricVersionId, TakeId } from "../src/domain/ids";
import {
  type GenerationJob,
  type IllegalTransition,
  JOB_DEADLINE_MS,
  type JobEvent,
  queuedJob,
  transition,
} from "../src/domain/jobs";
import { matchLyrics, needsLyricReview } from "../src/domain/lyricMatch";
import { err, ok, type Result } from "../src/domain/result";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, mutation, query } from "./_generated/server";
import { findLyricVersion, loadProject, mintId, toJob } from "./model";
import { vJobFailure, vJobId, vLyricMatch, vLyricVersionId, vProjectId } from "./validators";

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
  args: {
    projectId: vProjectId,
    lyricVersionId: vLyricVersionId,
    direction: v.string(),
    requestId: v.optional(vJobId),
  },
  handler: async (
    ctx,
    { projectId, lyricVersionId, direction, requestId },
  ): Promise<Result<JobId, SubmitError>> => {
    const project = await loadProject(ctx, projectId);
    if (requestId) {
      const previous = await ctx.db
        .query("jobs")
        .withIndex("by_job", (q) => q.eq("id", requestId))
        .unique();
      if (previous) {
        if (
          previous.projectId !== projectId ||
          previous.lyricVersionId !== lyricVersionId ||
          previous.direction !== direction
        )
          throw new Error("Submission ID reused for different inputs");
        return ok(previous.id);
      }
    }
    const version = await findLyricVersion(ctx, projectId, lyricVersionId);
    if (version === null) {
      return err({ kind: "lyric-version-not-found", lyricVersionId });
    }
    const job = queuedJob({
      id: requestId ?? mintId<JobId>(),
      projectId,
      lyricVersionId,
      direction,
      createdAt: Date.now(),
    });
    await ctx.db.insert("jobs", {
      ...job,
      firstCaptureAt: project.createdAt,
      snapshotAt: version.createdAt,
    });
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
    const existing = await ctx.db
      .query("jobs")
      .withIndex("by_job", (q) => q.eq("id", jobId))
      .unique();
    if (!existing) return null;
    if (existing.state === "running") {
      // A claimed submission without a receipt is ambiguous: never POST it again.
      if (!existing.interactionId) return null;
      const version = await findLyricVersion(ctx, existing.projectId, existing.lyricVersionId);
      return version
        ? {
            snapshot: version.snapshot,
            direction: existing.direction,
            interactionId: existing.interactionId,
          }
        : null;
    }
    if (existing.state !== "queued") return null;
    let budget = await ctx.db
      .query("generationBudget")
      .withIndex("by_name", (q) => q.eq("name", "lyria"))
      .unique();
    if (!budget) {
      // Include legacy attempts when upgrading a deployment that already rendered songs.
      const oldJobs = await ctx.db.query("jobs").collect();
      const id = await ctx.db.insert("generationBudget", {
        name: "lyria",
        reserved: oldJobs.reduce((sum, job) => sum + job.attempts, 0),
        rendered: oldJobs.filter((job) => job.state === "succeeded").length,
      });
      budget = await ctx.db.get("generationBudget", id);
    }
    if (!budget || budget.reserved >= 300) {
      await applyEvent(ctx, jobId, {
        kind: "fail",
        failure: {
          reason: "spending_limit",
          detail: "Deployment limit reached: 300 song render attempts. No provider call was made.",
        },
      });
      return null;
    }
    const started = await applyEvent(ctx, jobId, { kind: "start" });
    if (!started.ok) return null;
    await ctx.db.patch("generationBudget", budget._id, { reserved: budget.reserved + 1 });
    await ctx.db.patch("jobs", existing._id, { renderStartedAt: Date.now() });
    const { projectId, lyricVersionId, direction } = started.value;
    const version = await findLyricVersion(ctx, projectId, lyricVersionId);
    if (version === null) throw new Error(`job ${jobId} names missing version ${lyricVersionId}`);
    return { snapshot: version.snapshot, direction, interactionId: undefined };
  },
});

/** Commit the external receipt before reading more stream data or scheduling recovery. */
export const recordInteraction = internalMutation({
  args: { jobId: vJobId, interactionId: v.string() },
  handler: async (ctx, { jobId, interactionId }) => {
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_job", (q) => q.eq("id", jobId))
      .unique();
    if (!job) throw new Error("Missing generation job");
    if (job.interactionId && job.interactionId !== interactionId)
      throw new Error("Interaction cannot be replaced");
    await ctx.db.patch("jobs", job._id, { interactionId });
    if (job.state === "running" && !job.interactionId) {
      await ctx.scheduler.runAfter(120_000, internal.generation.run, { jobId });
    }
  },
});

export const review = mutation({
  args: { jobId: vJobId, decision: v.union(v.literal("accepted"), v.literal("rejected")) },
  handler: async (ctx, { jobId, decision }) => {
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_job", (q) => q.eq("id", jobId))
      .unique();
    if (job?.state !== "succeeded" || !job.take) throw new Error("No rendered take to review");
    const project = await loadProject(ctx, job.projectId);
    const now = Date.now();
    if (decision === "accepted" || project.currentJobId === job.id) {
      await ctx.db.patch(project._id, {
        currentJobId: decision === "accepted" ? job.id : undefined,
        updatedAt: now,
      });
    }
    await ctx.db.patch("jobs", job._id, {
      take: { ...job.take, status: decision },
      ...(decision === "accepted" ? { savedAt: job.savedAt ?? now } : {}),
    });
  },
});

export const recordTranscription = internalMutation({
  args: { jobId: vJobId, interactionId: v.string(), startedAt: v.number(), finishedAt: v.number() },
  handler: async (ctx, { jobId, ...transcription }) => {
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_job", (q) => q.eq("id", jobId))
      .unique();
    if (job) await ctx.db.patch("jobs", job._id, { transcription });
  },
});

/** Re-evaluate saved timestamped transcript evidence; never calls a provider or renders audio. */
export const recheck = internalMutation({
  args: { jobId: vJobId },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_job", (q) => q.eq("id", jobId))
      .unique();
    if (job?.state !== "succeeded" || job.take?.match.status !== "checked")
      throw new Error("No checked take to re-evaluate");
    const version = await findLyricVersion(ctx, job.projectId, job.lyricVersionId);
    if (!version) throw new Error("Missing submitted lyric version");
    const match = matchLyrics(version.snapshot, job.take.match.transcript);
    const status =
      job.take.status === "accepted" || job.take.status === "rejected"
        ? job.take.status
        : needsLyricReview(match)
          ? "needs_review"
          : "ready";
    await ctx.db.patch("jobs", job._id, { take: { ...job.take, match, status } });
    return { status, match };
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
        match: v.optional(vLyricMatch),
      }),
      v.object({ kind: v.literal("fail"), failure: vJobFailure }),
    ),
  },
  handler: async (ctx, { jobId, outcome }) => {
    const finished = await applyEvent(ctx, jobId, outcome);
    if (finished.ok && outcome.kind === "succeed") {
      const job = await ctx.db
        .query("jobs")
        .withIndex("by_job", (q) => q.eq("id", jobId))
        .unique();
      const match = outcome.match ?? {
        status: "unavailable" as const,
        words: [],
        extra: [],
        transcript: [],
        lockedMismatch: false,
        detail: "Lyric check unavailable",
      };
      if (job)
        await ctx.db.patch("jobs", job._id, {
          renderedAt: Date.now(),
          take: {
            id: mintId<TakeId>(),
            match,
            status: needsLyricReview(match) ? "needs_review" : "ready",
          },
        });
      const budget = await ctx.db
        .query("generationBudget")
        .withIndex("by_name", (q) => q.eq("name", "lyria"))
        .unique();
      if (budget)
        await ctx.db.patch("generationBudget", budget._id, { rendered: budget.rendered + 1 });
    }
    // The job was cancelled or timed out while the provider ran; its audio has no owner.
    if (!finished.ok && outcome.kind === "succeed") {
      const current = await ctx.db
        .query("jobs")
        .withIndex("by_job", (q) => q.eq("id", jobId))
        .unique();
      if (current?.state !== "succeeded" || current.resultStorageId !== outcome.resultStorageId) {
        await ctx.storage.delete(outcome.resultStorageId);
      }
    }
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
