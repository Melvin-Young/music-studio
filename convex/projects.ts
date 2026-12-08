import { ConvexError, v } from "convex/values";
import { db, type ProjectId } from "../src/domain/ids";
import type { LyricVersion } from "../src/domain/lyrics";
import type { Mix } from "../src/domain/mix";
import { mutation, query } from "./_generated/server";
import { findProject, loadProject, mintId, toJob } from "./model";
import { vLyricVersion, vProjectId } from "./validators";

const EMPTY_MIX: Mix = { backingId: null, backingGainDb: db(0), takes: [], limiter: true };

const byCreatedAt = (a: { createdAt: number }, b: { createdAt: number }) =>
  a.createdAt - b.createdAt;

/** `initialVersion` is the client-built root of the lyric history (`createHistory`). */
export const create = mutation({
  args: { title: v.string(), initialVersion: vLyricVersion },
  handler: async (ctx, { title, initialVersion }) => {
    if (initialVersion.parentId !== null) {
      throw new ConvexError({ kind: "initial-version-has-parent" });
    }
    const id = mintId<ProjectId>();
    const now = Date.now();
    await ctx.db.insert("projects", {
      id,
      title,
      createdAt: now,
      updatedAt: now,
      headLyricVersionId: initialVersion.id,
      mix: EMPTY_MIX,
    });
    await ctx.db.insert("lyricVersions", { projectId: id, ...initialVersion });
    return id;
  },
});

/** Most recently touched first. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const projects = await ctx.db.query("projects").withIndex("by_updated").order("desc").collect();
    return projects.map(({ id, title, createdAt, updatedAt, lastContext }) => ({
      id,
      title,
      createdAt,
      updatedAt,
      lastContext: lastContext ?? null,
    }));
  },
});

/** Everything the workspace needs to restore a project, or null for an unknown id. */
export const get = query({
  args: { projectId: vProjectId },
  handler: async (ctx, { projectId }) => {
    const project = await findProject(ctx, projectId);
    if (project === null) return null;
    const [versions, sources, jobs] = await Promise.all([
      ctx.db
        .query("lyricVersions")
        .withIndex("by_project_version", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("sources")
        .withIndex("by_project_source", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("jobs")
        .withIndex("by_project_version", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);
    const { _id, _creationTime, lastContext, ...fields } = project;
    return {
      project: { ...fields, lastContext: lastContext ?? null },
      lyricVersions: versions
        .map(({ _id, _creationTime, projectId: _projectId, ...version }): LyricVersion => version)
        .sort(byCreatedAt),
      sources: await Promise.all(
        sources
          .sort(byCreatedAt)
          .map(async ({ _id, _creationTime, ...source }) =>
            source.kind === "audio"
              ? { ...source, url: await ctx.storage.getUrl(source.storageId) }
              : source,
          ),
      ),
      jobs: await Promise.all(
        jobs
          .map(toJob)
          .sort(byCreatedAt)
          .map(async (job) =>
            job.state === "succeeded"
              ? { ...job, resultUrl: await ctx.storage.getUrl(job.resultStorageId) }
              : job,
          ),
      ),
    };
  },
});

/** A one-line note on what the user was doing, shown when they come back to the project. */
export const setLastContext = mutation({
  args: { projectId: vProjectId, lastContext: v.string() },
  handler: async (ctx, { projectId, lastContext }) => {
    const project = await loadProject(ctx, projectId);
    await ctx.db.patch("projects", project._id, { lastContext, updatedAt: Date.now() });
  },
});

export const rename = mutation({
  args: { projectId: vProjectId, title: v.string() },
  handler: async (ctx, { projectId, title }) => {
    const project = await loadProject(ctx, projectId);
    await ctx.db.patch("projects", project._id, { title, updatedAt: Date.now() });
  },
});
