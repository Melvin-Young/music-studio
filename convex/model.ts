import { ConvexError } from "convex/values";
import type { LyricVersionId, ProjectId } from "../src/domain/ids";
import type { GenerationJob } from "../src/domain/jobs";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

type Reader = Pick<QueryCtx, "db">;

/** Project, source, and job ids are minted here; lyric version and line ids come from the client. */
export const mintId = <Branded extends string>(): Branded => crypto.randomUUID() as Branded;

export const findProject = (ctx: Reader, projectId: ProjectId) =>
  ctx.db
    .query("projects")
    .withIndex("by_project", (q) => q.eq("id", projectId))
    .unique();

export async function loadProject(ctx: Reader, projectId: ProjectId): Promise<Doc<"projects">> {
  const project = await findProject(ctx, projectId);
  if (project === null) throw new ConvexError({ kind: "project-not-found", projectId });
  return project;
}

export const findLyricVersion = (ctx: Reader, projectId: ProjectId, versionId: LyricVersionId) =>
  ctx.db
    .query("lyricVersions")
    .withIndex("by_project_version", (q) => q.eq("projectId", projectId).eq("id", versionId))
    .unique();

export const toJob = ({ _id, _creationTime, ...job }: Doc<"jobs">): GenerationJob<Id<"_storage">> =>
  job;
