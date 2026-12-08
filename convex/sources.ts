import { ConvexError, v } from "convex/values";
import { type SourceId, sampleFrame } from "../src/domain/ids";
import { mutation } from "./_generated/server";
import { loadProject, mintId } from "./model";
import { queueTranscript } from "./sourcesWork";
import { vProjectId } from "./validators";

// Sources are original material: there is deliberately no update or delete.

export const generateUploadUrl = mutation({
  args: {},
  handler: (ctx) => ctx.storage.generateUploadUrl(),
});

/** Registers an uploaded recording; `storageId` comes from POSTing the file to `generateUploadUrl`. */
export const addAudio = mutation({
  args: {
    projectId: vProjectId,
    storageId: v.id("_storage"),
    sampleRate: v.number(),
    lengthFrames: v.number(),
    peaks: v.optional(v.array(v.number())),
    mimeType: v.string(),
    label: v.string(),
  },
  handler: async (
    ctx,
    { projectId, storageId, sampleRate, lengthFrames, mimeType, label, peaks },
  ) => {
    await loadProject(ctx, projectId);
    if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
      throw new ConvexError({ kind: "invalid-sample-rate", sampleRate });
    }
    if ((await ctx.db.system.get("_storage", storageId)) === null) {
      throw new ConvexError({ kind: "upload-not-found", storageId });
    }
    const id = mintId<SourceId>();
    await ctx.db.insert("sources", {
      id,
      projectId,
      kind: "audio",
      storageId,
      sampleRate,
      lengthFrames: sampleFrame(lengthFrames),
      mimeType,
      label,
      ...(peaks ? { peaks } : {}),
      createdAt: Date.now(),
    });
    await queueTranscript(ctx, projectId, id);
    return id;
  },
});

export const addText = mutation({
  args: { projectId: vProjectId, text: v.string() },
  handler: async (ctx, { projectId, text }) => {
    await loadProject(ctx, projectId);
    const id = mintId<SourceId>();
    await ctx.db.insert("sources", { id, projectId, kind: "text", text, createdAt: Date.now() });
    return id;
  },
});
