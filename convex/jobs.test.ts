import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { JobId } from "../src/domain/ids";
import { matchLyrics } from "../src/domain/lyricMatch";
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
  vi.unstubAllGlobals();
});

test("only one paid submission is claimed, and a receipt resumes without another reservation", async () => {
  const t = newBackend();
  const { jobId } = await submitJob(t);
  expect(await t.mutation(internal.jobs.begin, { jobId })).not.toBeNull();
  expect(await t.mutation(internal.jobs.begin, { jobId })).toBeNull();
  await t.mutation(internal.jobs.recordInteraction, { jobId, interactionId: "synthetic-receipt" });
  expect(await t.mutation(internal.jobs.begin, { jobId })).toMatchObject({
    interactionId: "synthetic-receipt",
  });
  expect(await t.run((ctx) => ctx.db.query("generationBudget").unique())).toMatchObject({
    reserved: 1,
  });
});

test("a repeated client submission ID creates one job and one reservation", async () => {
  const t = newBackend();
  const project = await createProject(t, "synthetic moon");
  const input = {
    projectId: project.projectId,
    lyricVersionId: project.history.headId,
    direction: "folk",
    requestId: "synthetic-request" as JobId,
  };
  expect(await t.mutation(api.jobs.submit, input)).toEqual(
    await t.mutation(api.jobs.submit, input),
  );
  expect(await jobsOf(t, project)).toHaveLength(1);
  await t.mutation(internal.jobs.begin, { jobId: input.requestId });
  expect(await t.mutation(internal.jobs.begin, { jobId: input.requestId })).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("generationBudget").unique())).toMatchObject({
    reserved: 1,
  });
});

test("the 300th reservation is allowed and the 301st fails visibly without a call", async () => {
  const t = newBackend();
  await t.run((ctx) =>
    ctx.db.insert("generationBudget", { name: "lyria", reserved: 299, rendered: 299 }),
  );
  const first = await submitJob(t);
  const second = await submitJob(t);
  expect(await t.mutation(internal.jobs.begin, { jobId: first.jobId })).not.toBeNull();
  expect(await t.mutation(internal.jobs.begin, { jobId: second.jobId })).toBeNull();
  expect(await jobsOf(t, second.project)).toMatchObject([
    { state: "failed", attempts: 0, failure: { reason: "spending_limit" } },
  ]);
});

test("locked mismatches become reviewable takes linked to the submitted version", async () => {
  const t = newBackend();
  const { project, jobId } = await submitJob(t);
  const input = await t.mutation(internal.jobs.begin, { jobId });
  if (!input) throw new Error("Missing input");
  for (const line of Object.values(input.snapshot.lines)) line.locked = true;
  const match = matchLyrics(input.snapshot, [{ text: "moon", start: 0, end: 1 }]);
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["synthetic MP3"])));
  await t.mutation(internal.jobs.finish, {
    jobId,
    outcome: { kind: "succeed", resultStorageId: storageId, resultMimeType: "audio/mp3", match },
  });
  expect(await jobsOf(t, project)).toMatchObject([
    {
      state: "succeeded",
      lyricVersionId: project.history.headId,
      take: { status: "needs_review", match: { lockedMismatch: true } },
    },
  ]);
  await t.mutation(api.jobs.review, { jobId, decision: "accepted" });
  expect(await jobsOf(t, project)).toMatchObject([{ take: { status: "accepted" } }]);
  await t.mutation(api.jobs.review, { jobId, decision: "rejected" });
  expect(await jobsOf(t, project)).toMatchObject([{ take: { status: "rejected" } }]);
});

test("configured action persists the receipt, stores MP3, checks words, and never POSTs on replay", async () => {
  vi.stubEnv("GEMINI_API_KEY", "synthetic-key");
  const t = newBackend();
  const { project, jobId } = await submitJob(t);
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
    const body = JSON.parse(String(options?.body ?? "{}"));
    if (body.model === "lyria-3.5")
      return new Response(
        'data: {"event_type":"interaction.created","interaction":{"id":"synthetic-id"}}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    if (body.model === "gemini-3.5-transcribe") {
      expect(body.generation_config.transcription_config.mode.timestamp_granularities).toEqual([
        "word",
      ]);
      return Response.json({
        status: "completed",
        steps: [
          {
            content: [
              {
                annotations: ["hook", "la", "la", "la"].map((text, index) => ({
                  type: "word_info",
                  text,
                  start_offset: `${index}s`,
                  end_offset: `${index + 1}s`,
                })),
              },
            ],
          },
        ],
      });
    }
    expect((await jobsOf(t, project))?.[0]?.interactionId).toBe("synthetic-id");
    return Response.json({
      id: "synthetic-id",
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [{ type: "audio", mime_type: "audio/mp3", data: btoa("synthetic MP3") }],
        },
      ],
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await t.action(internal.generation.run, { jobId });
  expect(await jobsOf(t, project)).toMatchObject([
    { state: "succeeded", resultMimeType: "audio/mp3", take: { status: "ready" } },
  ]);
  const count = fetcher.mock.calls.length;
  await t.action(internal.generation.run, { jobId });
  expect(fetcher).toHaveBeenCalledTimes(count);
});

test("a transcription failure preserves audio but cannot silently pass lyric review", async () => {
  vi.stubEnv("GEMINI_API_KEY", "synthetic-key");
  const t = newBackend();
  const { project, jobId } = await submitJob(t);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) => {
      const body = JSON.parse(String(options?.body ?? "{}"));
      return body.model === "gemini-3.5-transcribe"
        ? new Response("transcription unavailable", { status: 503 })
        : Response.json({
            id: "synthetic-id",
            status: "completed",
            steps: [
              {
                type: "model_output",
                content: [{ type: "audio", mime_type: "audio/mp3", data: btoa("synthetic MP3") }],
              },
            ],
          });
    }),
  );
  await t.action(internal.generation.run, { jobId });
  expect(await jobsOf(t, project)).toMatchObject([
    {
      state: "succeeded",
      take: {
        status: "needs_review",
        match: { status: "unavailable", detail: "HTTP 503: transcription unavailable" },
      },
    },
  ]);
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
