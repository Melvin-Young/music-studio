import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { JobId } from "../src/domain/ids";
import { api, internal } from "./_generated/api";
import { type Backend, type ClientProject, createProject, newBackend } from "./test.setup";

beforeEach(() => {
  vi.useFakeTimers();
  // A developer shell with a real key must never reach the paid provider from a test.
  vi.stubEnv("GEMINI_API_KEY", undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function submitJob(t: Backend): Promise<{ project: ClientProject; jobId: JobId }> {
  const project = await createProject(t, "[hook]\nla la la");
  const submitted = await t.mutation(api.jobs.submit, {
    projectId: project.projectId,
    lyricVersionId: project.history.headId,
    direction: "warm folk, female alto",
  });
  if (!submitted.ok) throw new Error(`submit rejected: ${submitted.error.kind}`);
  return { project, jobId: submitted.value };
}

const jobsOf = async (t: Backend, project: ClientProject) =>
  (await t.query(api.projects.get, { projectId: project.projectId }))?.jobs;

// convex-test keeps advancing the fake clock while a scheduled action runs, so draining with
// `runAllTimers` lets the 180 s deadline fire mid-action. Advancing by 0 runs only what is due now.
const runDueNow = (t: Backend) =>
  t.finishAllScheduledFunctions(() => {
    vi.advanceTimersByTime(0);
  });
const runPastDeadline = (t: Backend) => t.finishAllScheduledFunctions(vi.runAllTimers);

test("without GEMINI_API_KEY a submitted job ends failed with provider_unconfigured", async () => {
  const t = newBackend();
  const { project, jobId } = await submitJob(t);
  expect(await jobsOf(t, project)).toMatchObject([{ id: jobId, state: "queued" }]);

  await runDueNow(t);
  const failed = [
    {
      id: jobId,
      state: "failed",
      attempts: 0,
      failure: { reason: "provider_unconfigured" },
      lyricVersionId: project.history.headId,
    },
  ];
  expect(await jobsOf(t, project)).toMatchObject(failed);

  await runPastDeadline(t);
  expect(await jobsOf(t, project)).toMatchObject(failed);
});

test("providerStatus reports whether a key is set without returning it", async () => {
  const t = newBackend();
  expect(await t.query(api.jobs.providerStatus, {})).toEqual({ configured: false });

  vi.stubEnv("GEMINI_API_KEY", "test-key-not-real");
  const status = await t.query(api.jobs.providerStatus, {});
  expect(status).toEqual({ configured: true });
  expect(JSON.stringify(status)).not.toContain("test-key-not-real");
});

test("a cancelled job stays cancelled and cannot be cancelled again", async () => {
  const t = newBackend();
  const { project, jobId } = await submitJob(t);

  expect(await t.mutation(api.jobs.cancel, { jobId })).toEqual({ ok: true, value: null });
  await runPastDeadline(t);

  expect(await jobsOf(t, project)).toMatchObject([{ id: jobId, state: "cancelled" }]);
  expect(await t.mutation(api.jobs.cancel, { jobId })).toEqual({
    ok: false,
    error: { kind: "illegal-transition", from: "cancelled", event: "cancel" },
  });
});

test("a job unfinished at its deadline fails with timeout and keeps that outcome", async () => {
  const t = newBackend();
  const { project, jobId } = await submitJob(t);

  await t.mutation(internal.jobs.expire, { jobId });
  await runPastDeadline(t);

  expect(await jobsOf(t, project)).toMatchObject([
    { id: jobId, state: "failed", failure: { reason: "timeout" } },
  ]);
});

test("submitting against a version of another project is rejected", async () => {
  const t = newBackend();
  const project = await createProject(t, "mine");
  const other = await createProject(t, "theirs");

  const submitted = await t.mutation(api.jobs.submit, {
    projectId: project.projectId,
    lyricVersionId: other.history.headId,
    direction: "",
  });

  expect(submitted).toEqual({
    ok: false,
    error: { kind: "lyric-version-not-found", lyricVersionId: other.history.headId },
  });
  expect(await jobsOf(t, project)).toEqual([]);
});
