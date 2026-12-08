import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { sourcesWork } from "./sourcesWorkSchema";
import {
  vJobDoc,
  vJobId,
  vLyricVersion,
  vLyricVersionId,
  vMix,
  vProjectId,
  vSourceDoc,
} from "./validators";

// Every table keys rows by a client-visible domain `id`; Convex `_id`s never leave the backend.
export default defineSchema({
  singDrafts: defineTable({
    projectId: vProjectId,
    vibe: v.string(),
    state: v.union(
      v.literal("pending"),
      v.literal("failed"),
      v.literal("ready"),
      v.literal("accepted"),
    ),
    responseId: v.optional(v.string()),
    text: v.optional(v.string()),
    error: v.optional(v.string()),
    acceptedVersionId: v.optional(vLyricVersionId),
  }).index("by_project", ["projectId"]),
  sourcesWork,
  generationBudget: defineTable({
    name: v.literal("lyria"),
    reserved: v.number(),
    rendered: v.number(),
  }).index("by_name", ["name"]),
  projects: defineTable({
    id: vProjectId,
    title: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    currentJobId: v.optional(vJobId),
    headLyricVersionId: vLyricVersionId,
    mix: vMix,
    lastContext: v.optional(v.string()),
  })
    .index("by_project", ["id"])
    .index("by_updated", ["updatedAt"]),
  sources: defineTable(vSourceDoc).index("by_project_source", ["projectId", "id"]),
  lyricVersions: defineTable({ projectId: vProjectId, ...vLyricVersion.fields })
    .index("by_project_version", ["projectId", "id"])
    .index("by_project_parent", ["projectId", "parentId"]),
  jobs: defineTable(vJobDoc)
    .index("by_job", ["id"])
    .index("by_project_version", ["projectId", "lyricVersionId"]),
});
