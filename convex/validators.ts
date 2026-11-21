import { type Infer, type VFloat64, type VString, v } from "convex/values";
import type {
  BackingId,
  Db,
  JobId,
  LineId,
  LyricVersionId,
  ProjectId,
  SampleFrame,
  SourceId,
  TakeId,
  Tick,
} from "../src/domain/ids";
import type { Mix, Take } from "../src/domain/mix";

export const vProjectId = v.string() as VString<ProjectId>;
export const vSourceId = v.string() as VString<SourceId>;
export const vLyricVersionId = v.string() as VString<LyricVersionId>;
export const vLineId = v.string() as VString<LineId>;
export const vBackingId = v.string() as VString<BackingId>;
export const vTakeId = v.string() as VString<TakeId>;
export const vJobId = v.string() as VString<JobId>;
export const vSampleFrame = v.number() as VFloat64<SampleFrame>;
export const vTick = v.number() as VFloat64<Tick>;
export const vDb = v.number() as VFloat64<Db>;

export const vSourceRef = v.object({
  sourceId: vSourceId,
  range: v.optional(
    v.union(
      v.object({ start: vSampleFrame, end: vSampleFrame }),
      v.object({ startChar: v.number(), endChar: v.number() }),
    ),
  ),
});

export const vLyricLine = v.object({
  id: vLineId,
  text: v.string(),
  locked: v.boolean(),
  sourceRefs: v.array(vSourceRef),
  sectionLabel: v.union(v.string(), v.null()),
});

export const vLyricSnapshot = v.object({
  lines: v.record(vLineId, vLyricLine),
  order: v.array(vLineId),
});

export const vEditReason = v.union(
  v.object({ kind: v.literal("initial") }),
  v.object({ kind: v.literal("typing"), lineId: vLineId }),
  v.object({ kind: v.literal("insert") }),
  v.object({ kind: v.literal("insert-suggestion"), suggestionKind: v.string() }),
  v.object({ kind: v.literal("delete") }),
  v.object({ kind: v.literal("reorder") }),
  v.object({ kind: v.literal("duplicate") }),
  v.object({ kind: v.literal("lock") }),
  v.object({ kind: v.literal("section") }),
);

export const vLyricVersion = v.object({
  id: vLyricVersionId,
  parentId: v.union(vLyricVersionId, v.null()),
  snapshot: vLyricSnapshot,
  reason: vEditReason,
  createdAt: v.number(),
});

export const vTake = v.object({
  id: vTakeId,
  sourceId: vSourceId,
  startTick: vTick,
  trimStart: vSampleFrame,
  trimEnd: vSampleFrame,
  gainDb: vDb,
  muted: v.boolean(),
});

export const vMix = v.object({
  backingId: v.union(vBackingId, v.null()),
  backingGainDb: vDb,
  takes: v.array(vTake),
  limiter: v.boolean(),
});

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const takeMatchesDomain: Same<Infer<typeof vTake>, Take> = true;
const mixMatchesDomain: Same<Infer<typeof vMix>, Mix> = true;
void takeMatchesDomain;
void mixMatchesDomain;

const sourceFields = { id: vSourceId, projectId: vProjectId, createdAt: v.number() };

export const vSourceDoc = v.union(
  v.object({ ...sourceFields, kind: v.literal("text"), text: v.string() }),
  v.object({
    ...sourceFields,
    kind: v.literal("audio"),
    storageId: v.id("_storage"),
    sampleRate: v.number(),
    lengthFrames: vSampleFrame,
    mimeType: v.string(),
    label: v.string(),
  }),
);

export const vJobFailure = v.object({
  reason: v.union(
    v.literal("provider_unconfigured"),
    v.literal("provider_error"),
    v.literal("timeout"),
    v.literal("lyric_mismatch_rejected"),
  ),
  detail: v.string(),
});

const jobFields = {
  id: vJobId,
  projectId: vProjectId,
  lyricVersionId: vLyricVersionId,
  direction: v.string(),
  provider: v.literal("lyria-3.5"),
  attempts: v.number(),
  createdAt: v.number(),
  deadlineAt: v.number(),
};

export const vJobDoc = v.union(
  v.object({ ...jobFields, state: v.literal("queued") }),
  v.object({ ...jobFields, state: v.literal("running") }),
  v.object({
    ...jobFields,
    state: v.literal("succeeded"),
    resultStorageId: v.id("_storage"),
    resultMimeType: v.string(),
  }),
  v.object({ ...jobFields, state: v.literal("failed"), failure: vJobFailure }),
  v.object({ ...jobFields, state: v.literal("cancelled") }),
);
