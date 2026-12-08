import { v } from "convex/values";
import type { LyricVersionId } from "../src/domain/ids";
import { err, ok, type Result } from "../src/domain/result";
import { mutation } from "./_generated/server";
import { findLyricVersion, loadProject } from "./model";
import { vLyricVersion, vLyricVersionId, vProjectId } from "./validators";

type HeadConflict = { kind: "head-conflict"; currentHeadId: LyricVersionId };
export type CommitError =
  | HeadConflict
  | { kind: "parent-mismatch"; expectedParentId: LyricVersionId | null }
  | { kind: "version-exists" }
  | { kind: "not-coalescible" };
export type SetHeadError = HeadConflict | { kind: "version-not-found"; versionId: LyricVersionId };
type HeadMoved = { headId: LyricVersionId };

/**
 * Appends a client-built version and moves head to it, but only if head is still
 * `expectedHeadId`. With `replacesHeadId`, the new version must continue the head's typing
 * on the same line (the only edit the domain coalesces); the old head is then deleted
 * unless a child version or a job still points at it.
 */
export const commit = mutation({
  args: {
    projectId: vProjectId,
    expectedHeadId: vLyricVersionId,
    version: vLyricVersion,
    replacesHeadId: v.optional(vLyricVersionId),
  },
  handler: async (
    ctx,
    { projectId, expectedHeadId, version, replacesHeadId },
  ): Promise<Result<HeadMoved, CommitError>> => {
    const project = await loadProject(ctx, projectId);
    if (project.headLyricVersionId !== expectedHeadId) {
      return err({ kind: "head-conflict", currentHeadId: project.headLyricVersionId });
    }
    const head = await findLyricVersion(ctx, projectId, expectedHeadId);
    if (head === null) throw new Error(`project ${projectId} head ${expectedHeadId} is missing`);
    const coalescing = replacesHeadId === head.id;
    if (
      coalescing &&
      !(
        head.reason.kind === "typing" &&
        version.reason.kind === "typing" &&
        head.reason.lineId === version.reason.lineId
      )
    ) {
      return err({ kind: "not-coalescible" });
    }
    const expectedParentId = coalescing ? head.parentId : head.id;
    if (version.parentId !== expectedParentId) {
      return err({ kind: "parent-mismatch", expectedParentId });
    }
    if ((await findLyricVersion(ctx, projectId, version.id)) !== null) {
      return err({ kind: "version-exists" });
    }
    await ctx.db.insert("lyricVersions", { projectId, ...version });
    await ctx.db.patch("projects", project._id, {
      headLyricVersionId: version.id,
      updatedAt: Date.now(),
    });
    if (coalescing) {
      const child = await ctx.db
        .query("lyricVersions")
        .withIndex("by_project_parent", (q) => q.eq("projectId", projectId).eq("parentId", head.id))
        .first();
      const job = await ctx.db
        .query("jobs")
        .withIndex("by_project_version", (q) =>
          q.eq("projectId", projectId).eq("lyricVersionId", head.id),
        )
        .first();
      if (child === null && job === null) await ctx.db.delete("lyricVersions", head._id);
    }
    return ok({ headId: version.id });
  },
});

/** Undo and redo: moves head to another version of the same project. */
export const setHead = mutation({
  args: { projectId: vProjectId, expectedHeadId: vLyricVersionId, versionId: vLyricVersionId },
  handler: async (
    ctx,
    { projectId, expectedHeadId, versionId },
  ): Promise<Result<HeadMoved, SetHeadError>> => {
    const project = await loadProject(ctx, projectId);
    if (project.headLyricVersionId !== expectedHeadId) {
      return err({ kind: "head-conflict", currentHeadId: project.headLyricVersionId });
    }
    if ((await findLyricVersion(ctx, projectId, versionId)) === null) {
      return err({ kind: "version-not-found", versionId });
    }
    await ctx.db.patch("projects", project._id, {
      headLyricVersionId: versionId,
      updatedAt: Date.now(),
    });
    return ok({ headId: versionId });
  },
});
