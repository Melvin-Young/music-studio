import { expect, test } from "vitest";
import { db, type JobId, sampleFrame } from "../src/domain/ids";
import { queuedJob } from "../src/domain/jobs";
import { playbackMix } from "../src/domain/MixArrangement";
import { newSongLane, selectedSongSource } from "../src/ui/state/MixArrangement";
import { api } from "./_generated/api";
import { createProject, newBackend } from "./test.setup";

test("a stored render opens as a full song and keeps its region after reload", async () => {
  const t = newBackend();
  const { projectId, history } = await createProject(t, "A full song");
  const id = "complete-song" as JobId;
  await t.run(async (ctx) => {
    const resultStorageId = await ctx.storage.store(new Blob(["fixture"], { type: "audio/wav" }));
    await ctx.db.insert("jobs", {
      ...queuedJob({
        id,
        projectId,
        lyricVersionId: history.headId,
        direction: "Pop demo",
        createdAt: 1,
      }),
      state: "succeeded",
      resultStorageId,
      resultMimeType: "audio/wav",
    });
  });
  const project = await t.query(api.projects.get, { projectId });
  if (!project) throw new Error("Missing project");
  const job = project.jobs[0];
  if (job?.state !== "succeeded") throw new Error("Missing generated fixture");
  const lane = newSongLane(job, 44100, sampleFrame(44100));
  lane.take.trimStart = sampleFrame(1200);
  lane.take.gainDb = db(-3);
  const mix = { ...project.project.mix, activeSong: id, songLanes: { [id]: lane } };
  expect(await t.mutation(api.mix.update, { projectId, mix })).toEqual({ ok: true, value: null });
  const fresh = await t.query(api.projects.get, { projectId });
  if (!fresh) throw new Error("Missing saved project");
  expect(playbackMix(fresh.project.mix).takes).toEqual([lane.take]);
  expect(selectedSongSource(fresh.project.mix, fresh.jobs)).toMatchObject({
    label: "Pop demo",
    storageId: job.resultStorageId,
    url: expect.any(String),
  });
  const other = await createProject(t, "Another song");
  expect(await t.mutation(api.mix.update, { projectId: other.projectId, mix })).toMatchObject({
    ok: false,
    error: { kind: "invalid-song-lane" },
  });
});
