import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { toText } from "../src/domain/lyrics";
import { api, internal } from "./_generated/api";
import { commitCommand, createProject, newBackend } from "./test.setup";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("OPENAI_API_KEY", undefined);
  vi.stubEnv("GEMINI_API_KEY", undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("two taps share a pending proposal; failure leaves the sheet intact and allows a retry", async () => {
  const t = newBackend();
  const { projectId, history } = await createProject(t, "unchanged");
  const args = { projectId, vibe: "night ferry" };
  const id = await t.mutation(api.sing.propose, args);
  expect(await t.mutation(api.sing.propose, args)).toBe(id);
  await t.action(internal.singWriter.run, { id, vibe: args.vibe });
  expect((await t.query(api.sing.status, { projectId })).draft).toMatchObject({ state: "failed" });
  expect((await t.query(api.projects.get, { projectId }))?.project.headLyricVersionId).toBe(
    history.headId,
  );
  expect(await t.mutation(api.sing.propose, args)).not.toBe(id);
});

test("edited draft becomes one new version with lock and source context intact", async () => {
  const t = newBackend();
  const project = await createProject(t, "keep this");
  const lineId = Object.values(project.history.versions)[0]?.snapshot.order[0];
  if (!lineId) throw new Error("Missing test line");
  const updated = await commitCommand(t, project, { kind: "setLocked", lineId, locked: true }, 1);
  const { projectId } = project;
  const id = await t.mutation(api.sing.propose, { projectId, vibe: "the tide" });
  await t.mutation(internal.sing.update, { id, text: "new words" });
  const input = { projectId, id, expectedHead: updated.history.headId, text: "my edited words" };
  await expect(
    t.mutation(api.sing.accept, { ...input, expectedHead: project.history.headId }),
  ).rejects.toThrow("lyrics changed");
  const head = await t.mutation(api.sing.accept, input);
  const workspace = await t.query(api.projects.get, { projectId });
  const version = workspace?.lyricVersions.find((v) => v.id === head);
  if (!version) throw new Error("Missing draft version");
  expect(version.parentId).toBe(input.expectedHead);
  expect(toText(version.snapshot)).toBe("keep this\nmy edited words");
  expect(version.snapshot.lines[lineId]?.locked).toBe(true);
  expect((await t.query(api.sing.status, { projectId })).draft?.acceptedVersionId).toBe(head);
});

test("a later acceptance changes the current recording and preserves the first saved time on replay", async () => {
  const t = newBackend();
  const { projectId, history } = await createProject(t, "line one");
  const input = { projectId, lyricVersionId: history.headId, direction: "Future bass" };
  async function ready() {
    const job = await t.mutation(api.jobs.submit, input);
    if (!job.ok) throw new Error("Submission failed");
    const jobId = job.value;
    await t.mutation(internal.jobs.begin, { jobId });
    const resultStorageId = await t.run((ctx) => ctx.storage.store(new Blob(["synthetic"])));
    await t.mutation(internal.jobs.finish, {
      jobId,
      outcome: { kind: "succeed", resultStorageId, resultMimeType: "audio/mp3" },
    });
    return jobId;
  }
  const first = await ready();
  await t.mutation(api.jobs.review, { jobId: first, decision: "accepted" });
  const take = (await t.query(api.projects.get, { projectId }))?.jobs[0];
  expect(take).toMatchObject({
    snapshotAt: 0,
    firstCaptureAt: expect.any(Number),
    createdAt: expect.any(Number),
    renderedAt: expect.any(Number),
    savedAt: expect.any(Number),
  });
  vi.setSystemTime(Date.now() + 10000);
  await t.mutation(api.jobs.review, { jobId: first, decision: "accepted" });
  expect((await t.query(api.projects.get, { projectId }))?.jobs[0]?.savedAt).toBe(take?.savedAt);
  const second = await ready();
  await t.mutation(api.jobs.review, { jobId: second, decision: "accepted" });
  await t.mutation(api.jobs.review, { jobId: first, decision: "rejected" });
  expect(await t.query(api.sing.status, { projectId })).toMatchObject({
    currentJobId: second,
    remaining: 298,
  });
  await t.mutation(api.jobs.review, { jobId: second, decision: "rejected" });
  expect(await t.query(api.sing.status, { projectId })).toMatchObject({
    currentJobId: null,
    remaining: 298,
  });
});
