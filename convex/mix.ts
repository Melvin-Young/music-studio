import type { JobId, SourceId, TakeId } from "../src/domain/ids";
import { checkMixValues, type MixValueError } from "../src/domain/mix";
import { err, ok, type Result } from "../src/domain/result";
import { mutation } from "./_generated/server";
import { loadProject } from "./model";
import { vMix, vProjectId } from "./validators";

export type MixError =
  | { kind: "invalid-take-source"; takeId: TakeId; sourceId: SourceId }
  | MixValueError;

/** Replaces the project's mix; every take must place an audio source of this project. */
export const update = mutation({
  args: { projectId: vProjectId, mix: vMix },
  handler: async (ctx, { projectId, mix }): Promise<Result<null, MixError>> => {
    const project = await loadProject(ctx, projectId);
    const valueError = checkMixValues(mix);
    if (valueError !== null) return err(valueError);
    for (const jobId of Object.keys(mix.songLanes ?? {})) {
      const job = await ctx.db
        .query("jobs")
        .withIndex("by_job", (q) => q.eq("id", jobId as JobId))
        .unique();
      if (job?.state !== "succeeded" || job.projectId !== projectId)
        return err({ kind: "invalid-song-lane", jobId });
    }
    for (const take of mix.takes) {
      const source = await ctx.db
        .query("sources")
        .withIndex("by_project_source", (q) => q.eq("projectId", projectId).eq("id", take.sourceId))
        .unique();
      if (source?.kind !== "audio") {
        return err({ kind: "invalid-take-source", takeId: take.id, sourceId: take.sourceId });
      }
    }
    await ctx.db.patch("projects", project._id, { mix, updatedAt: Date.now() });
    return ok(null);
  },
});
