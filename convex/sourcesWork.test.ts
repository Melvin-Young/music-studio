import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { createProject, newBackend } from "./test.setup";

test("capture persists playable audio through failure and a retry reuses the job", async () => {
  vi.useFakeTimers();
  try {
    const t = newBackend();
    const { projectId } = await createProject(t, "");
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob(["synthetic"], { type: "audio/wav" })),
    );
    const sourceId = await t.mutation(api.sources.addAudio, {
      projectId,
      storageId,
      label: "Hummed memo",
      sampleRate: 100,
      lengthFrames: 250,
      mimeType: "audio/wav",
    });
    const args = { projectId, selection: [{ sourceId }], mode: "transcribe" as const };
    const id = await t.mutation(api.sourcesWork.submit, args);
    expect(await t.mutation(api.sourcesWork.submit, args)).toBe(id);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const jobs = await t.query(api.sourcesWork.list, { projectId });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: "failed", attempt: 1 });
    const saved = await t.query(api.projects.get, { projectId });
    expect(saved?.sources[0]).toMatchObject({
      id: sourceId,
      label: "Hummed memo",
      url: expect.any(String),
    });
    await t.mutation(api.sourcesWork.retry, { id });
    expect((await t.query(api.sourcesWork.list, { projectId }))[0]).toMatchObject({
      _id: id,
      attempt: 2,
      status: "queued",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  } finally {
    vi.useRealTimers();
  }
});
