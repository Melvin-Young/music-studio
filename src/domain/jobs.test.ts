import { describe, expect, test } from "vitest";
import type { JobId, LyricVersionId, ProjectId } from "./ids";
import {
  type GenerationJob,
  JOB_DEADLINE_MS,
  type JobEvent,
  type JobState,
  queuedJob,
  transition,
} from "./jobs";

const queued = queuedJob({
  id: "job-1" as JobId,
  projectId: "project-1" as ProjectId,
  lyricVersionId: "version-1" as LyricVersionId,
  direction: "warm folk",
  createdAt: 1_000,
});

const succeed: JobEvent = {
  kind: "succeed",
  resultStorageId: "blob-1",
  resultMimeType: "audio/wav",
};
const fail: JobEvent = { kind: "fail", failure: { reason: "provider_error", detail: "boom" } };
const events: JobEvent[] = [{ kind: "start" }, succeed, fail, { kind: "cancel" }];

const run = (job: GenerationJob, ...steps: JobEvent[]): GenerationJob =>
  steps.reduce((current, event) => {
    const next = transition(current, event);
    if (!next.ok) throw new Error(`rejected ${event.kind} from ${current.state}`);
    return next.value;
  }, job);

describe("generation job state machine", () => {
  test("a new job is queued with a deadline after submission", () => {
    expect(queued).toMatchObject({
      state: "queued",
      attempts: 0,
      deadlineAt: 1_000 + JOB_DEADLINE_MS,
    });
  });

  test("start counts an attempt and success records the result", () => {
    expect(run(queued, { kind: "start" }, succeed)).toEqual({
      ...queued,
      attempts: 1,
      state: "succeeded",
      resultStorageId: "blob-1",
      resultMimeType: "audio/wav",
    });
  });

  test("a queued job can fail without ever starting", () => {
    expect(run(queued, fail)).toEqual({
      ...queued,
      state: "failed",
      failure: { reason: "provider_error", detail: "boom" },
    });
  });

  test("succeeded -> running is rejected", () => {
    const succeeded = run(queued, { kind: "start" }, succeed);
    expect(transition(succeeded, { kind: "start" })).toEqual({
      ok: false,
      error: { kind: "illegal-transition", from: "succeeded", event: "start" },
    });
  });

  test("a queued job cannot succeed without running", () => {
    expect(transition(queued, succeed).ok).toBe(false);
  });

  const terminal: [JobState, GenerationJob][] = [
    ["succeeded", run(queued, { kind: "start" }, succeed)],
    ["failed", run(queued, fail)],
    ["cancelled", run(queued, { kind: "cancel" })],
  ];
  test.each(terminal)("a %s job accepts no further events", (state, job) => {
    for (const event of events) {
      expect(transition(job, event)).toEqual({
        ok: false,
        error: { kind: "illegal-transition", from: state, event: event.kind },
      });
    }
  });
});
