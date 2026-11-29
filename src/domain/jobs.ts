import type { JobId, LyricVersionId, ProjectId, TakeId } from "./ids";
import type { LyricMatch } from "./lyricMatch";
import { err, ok, type Result } from "./result";

/** A job still queued or running this long after submission fails with `timeout`. */
export const JOB_DEADLINE_MS = 300_000;

export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export type FailureReason =
  | "provider_unconfigured"
  | "provider_error"
  | "spending_limit"
  | "timeout"
  | "lyric_mismatch_rejected";

export interface JobFailure {
  reason: FailureReason;
  detail: string;
}

export interface JobFields {
  id: JobId;
  projectId: ProjectId;
  lyricVersionId: LyricVersionId;
  direction: string;
  provider: "lyria-3.5";
  /** Provider calls started for this job. */
  attempts: number;
  createdAt: number;
  deadlineAt: number;
  interactionId?: string;
  renderStartedAt?: number;
  renderedAt?: number;
  firstCaptureAt?: number;
  snapshotAt?: number;
  savedAt?: number;
  transcription?: { interactionId: string; startedAt: number; finishedAt: number };
  take?: {
    id: TakeId;
    status: "needs_review" | "ready" | "accepted" | "rejected";
    match: LyricMatch;
  };
}

/** `StorageRef` names a stored result blob; the host narrows it to its own storage id type. */
export type GenerationJob<StorageRef extends string = string> = JobFields &
  (
    | { state: "queued" }
    | { state: "running" }
    | { state: "succeeded"; resultStorageId: StorageRef; resultMimeType: string }
    | { state: "failed"; failure: JobFailure }
    | { state: "cancelled" }
  );

export type JobEvent<StorageRef extends string = string> =
  | { kind: "start" }
  | { kind: "succeed"; resultStorageId: StorageRef; resultMimeType: string }
  | { kind: "fail"; failure: JobFailure }
  | { kind: "cancel" };

export interface IllegalTransition {
  kind: "illegal-transition";
  from: JobState;
  event: JobEvent["kind"];
}

/** Each event has one target state (start: running, succeed: succeeded, fail: failed, cancel: cancelled). */
const ACCEPTED_EVENTS: {
  readonly [S in JobState]: Readonly<Partial<Record<JobEvent["kind"], true>>>;
} = {
  queued: { start: true, fail: true, cancel: true },
  running: { succeed: true, fail: true, cancel: true },
  succeeded: {},
  failed: {},
  cancelled: {},
};

export function queuedJob(
  fields: Pick<JobFields, "id" | "projectId" | "lyricVersionId" | "direction" | "createdAt">,
): JobFields & { state: "queued" } {
  return {
    ...fields,
    provider: "lyria-3.5",
    attempts: 0,
    deadlineAt: fields.createdAt + JOB_DEADLINE_MS,
    state: "queued",
  };
}

const jobFields = (job: JobFields): JobFields => ({
  id: job.id,
  projectId: job.projectId,
  lyricVersionId: job.lyricVersionId,
  direction: job.direction,
  provider: job.provider,
  attempts: job.attempts,
  createdAt: job.createdAt,
  deadlineAt: job.deadlineAt,
  ...(job.firstCaptureAt !== undefined ? { firstCaptureAt: job.firstCaptureAt } : {}),
  ...(job.snapshotAt !== undefined ? { snapshotAt: job.snapshotAt } : {}),
  ...(job.savedAt !== undefined ? { savedAt: job.savedAt } : {}),
  ...(job.interactionId ? { interactionId: job.interactionId } : {}),
  ...(job.renderStartedAt !== undefined ? { renderStartedAt: job.renderStartedAt } : {}),
  ...(job.renderedAt !== undefined ? { renderedAt: job.renderedAt } : {}),
  ...(job.take ? { take: job.take } : {}),
  ...(job.transcription ? { transcription: job.transcription } : {}),
});

export function transition<StorageRef extends string>(
  job: GenerationJob<StorageRef>,
  event: JobEvent<StorageRef>,
): Result<GenerationJob<StorageRef>, IllegalTransition> {
  if (!ACCEPTED_EVENTS[job.state][event.kind]) {
    return err({ kind: "illegal-transition", from: job.state, event: event.kind });
  }
  const fields = jobFields(job);
  switch (event.kind) {
    case "start":
      return ok({ ...fields, attempts: fields.attempts + 1, state: "running" });
    case "succeed":
      return ok({
        ...fields,
        state: "succeeded",
        resultStorageId: event.resultStorageId,
        resultMimeType: event.resultMimeType,
      });
    case "fail":
      return ok({ ...fields, state: "failed", failure: event.failure });
    case "cancel":
      return ok({ ...fields, state: "cancelled" });
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}
