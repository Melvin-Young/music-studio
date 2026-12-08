import { afterEach, describe, expect, test, vi } from "vitest";
import { db, type LineId, type SourceId, sampleFrame, type TakeId, tick } from "../src/domain/ids";
import { commit, headVersion } from "../src/domain/lyrics";
import type { Take } from "../src/domain/mix";
import { api } from "./_generated/api";
import * as sourceFunctions from "./sources";
import {
  type Backend,
  type ClientProject,
  clientIds,
  commitCommand,
  createProject,
  newBackend,
} from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const firstLine = (project: ClientProject): LineId => {
  const lineId = headVersion(project.history).snapshot.order[0];
  if (lineId === undefined) throw new Error("project has no lines");
  return lineId;
};

const load = async (t: Backend, project: ClientProject) => {
  const loaded = await t.query(api.projects.get, { projectId: project.projectId });
  if (loaded === null) throw new Error("project not found");
  return loaded;
};

const storeAudio = (t: Backend) =>
  t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(64)], { type: "audio/wav" })));

describe("lyric history", () => {
  test("a reload restores the committed head snapshot and every version", async () => {
    const t = newBackend();
    let project = await createProject(t, "first line\nsecond line");
    const line = firstLine(project);
    project = await commitCommand(
      t,
      project,
      { kind: "setLineText", lineId: line, text: "first line, rewritten" },
      10_000,
    );
    project = await commitCommand(
      t,
      project,
      { kind: "insertLines", afterLineId: line, text: "a new middle" },
      20_000,
    );
    project = await commitCommand(
      t,
      project,
      { kind: "setLocked", lineId: line, locked: true },
      30_000,
    );

    const loaded = await load(t, project);
    const head = headVersion(project.history);
    expect(loaded.project.headLyricVersionId).toBe(head.id);
    expect(loaded.lyricVersions.find((version) => version.id === head.id)).toEqual(head);
    expect(loaded.lyricVersions.map((version) => version.id)).toEqual(
      Object.keys(project.history.versions),
    );
  });

  test("a commit against a stale head is rejected and head stays put", async () => {
    const t = newBackend();
    const original = await createProject(t, "one\ntwo");
    const line = firstLine(original);
    const advanced = await commitCommand(
      t,
      original,
      { kind: "setLineText", lineId: line, text: "uno" },
      10_000,
    );
    const otherTab = commit(
      original.history,
      { kind: "setLineText", lineId: line, text: "eins" },
      10_500,
      clientIds,
    );
    if (!otherTab.ok) throw new Error("edit rejected");

    const result = await t.mutation(api.lyrics.commit, {
      projectId: original.projectId,
      expectedHeadId: original.history.headId,
      version: headVersion(otherTab.value),
    });

    expect(result).toEqual({
      ok: false,
      error: { kind: "head-conflict", currentHeadId: advanced.history.headId },
    });
    const loaded = await load(t, advanced);
    expect(loaded.project.headLyricVersionId).toBe(advanced.history.headId);
    expect(loaded.lyricVersions.map((version) => version.id)).toEqual(
      Object.keys(advanced.history.versions),
    );
  });

  test("coalesced typing replaces the old head, so the server holds the client's versions", async () => {
    const t = newBackend();
    let project = await createProject(t, "one");
    const line = firstLine(project);
    project = await commitCommand(
      t,
      project,
      { kind: "setLineText", lineId: line, text: "o" },
      10_000,
    );
    project = await commitCommand(
      t,
      project,
      { kind: "setLineText", lineId: line, text: "on" },
      10_500,
    );

    expect(Object.keys(project.history.versions)).toHaveLength(2);
    const loaded = await load(t, project);
    expect(loaded.lyricVersions.map((version) => version.id)).toEqual(
      Object.keys(project.history.versions),
    );
    expect(loaded.project.headLyricVersionId).toBe(project.history.headId);
  });

  test("replacesHeadId on a non-typing head is refused and the head survives", async () => {
    const t = newBackend();
    let project = await createProject(t, "one");
    const line = firstLine(project);
    project = await commitCommand(
      t,
      project,
      { kind: "setLocked", lineId: line, locked: true },
      10_000,
    );
    const lockedHead = headVersion(project.history);
    const next = commit(
      project.history,
      { kind: "setLocked", lineId: line, locked: false },
      10_100,
      clientIds,
    );
    if (!next.ok) throw new Error("edit rejected");

    const result = await t.mutation(api.lyrics.commit, {
      projectId: project.projectId,
      expectedHeadId: lockedHead.id,
      version: { ...headVersion(next.value), parentId: lockedHead.parentId },
      replacesHeadId: lockedHead.id,
    });

    expect(result).toEqual({ ok: false, error: { kind: "not-coalescible" } });
    const loaded = await load(t, project);
    expect(loaded.lyricVersions.map((version) => version.id)).toContain(lockedHead.id);
    expect(loaded.project.headLyricVersionId).toBe(lockedHead.id);
  });

  test("a version a job was submitted against survives typing coalescing", async () => {
    vi.useFakeTimers();
    const t = newBackend();
    let project = await createProject(t, "one");
    const line = firstLine(project);
    project = await commitCommand(
      t,
      project,
      { kind: "setLineText", lineId: line, text: "o" },
      10_000,
    );
    const pinned = project.history.headId;
    await t.mutation(api.jobs.submit, {
      projectId: project.projectId,
      lyricVersionId: pinned,
      direction: "folk",
    });
    project = await commitCommand(
      t,
      project,
      { kind: "setLineText", lineId: line, text: "on" },
      10_500,
    );

    const loaded = await load(t, project);
    expect(loaded.lyricVersions.map((version) => version.id)).toContain(pinned);
    expect(loaded.project.headLyricVersionId).toBe(project.history.headId);
  });

  test("setHead moves head within the project and refuses another project's version", async () => {
    const t = newBackend();
    let project = await createProject(t, "one");
    const root = project.history.headId;
    project = await commitCommand(
      t,
      project,
      { kind: "setLocked", lineId: firstLine(project), locked: true },
      10_000,
    );
    const other = await createProject(t, "elsewhere");

    const undone = await t.mutation(api.lyrics.setHead, {
      projectId: project.projectId,
      expectedHeadId: project.history.headId,
      versionId: root,
    });
    const foreign = await t.mutation(api.lyrics.setHead, {
      projectId: project.projectId,
      expectedHeadId: root,
      versionId: other.history.headId,
    });

    expect(undone).toEqual({ ok: true, value: { headId: root } });
    expect(foreign).toEqual({
      ok: false,
      error: { kind: "version-not-found", versionId: other.history.headId },
    });
    expect((await load(t, project)).project.headLyricVersionId).toBe(root);
  });
});

describe("sources", () => {
  test("addAudio stores the recording's metadata and a playable URL", async () => {
    const t = newBackend();
    const project = await createProject(t, "x");
    const storageId = await storeAudio(t);

    const sourceId = await t.mutation(api.sources.addAudio, {
      projectId: project.projectId,
      storageId,
      sampleRate: 48_000,
      lengthFrames: 96_000,
      mimeType: "audio/wav",
      label: "voice memo",
    });

    expect((await load(t, project)).sources).toEqual([
      {
        id: sourceId,
        projectId: project.projectId,
        kind: "audio",
        storageId,
        sampleRate: 48_000,
        lengthFrames: 96_000,
        mimeType: "audio/wav",
        label: "voice memo",
        createdAt: expect.any(Number),
        url: expect.any(String),
      },
    ]);
  });

  test("sources can be added but never updated or deleted", () => {
    expect(Object.keys(sourceFunctions).sort()).toEqual([
      "addAudio",
      "addText",
      "generateUploadUrl",
    ]);
  });
});

describe("mix", () => {
  test("takes must place an audio source of the same project", async () => {
    const t = newBackend();
    const project = await createProject(t, "x");
    const other = await createProject(t, "y");
    const storageId = await storeAudio(t);
    const audio = { storageId, sampleRate: 44_100, lengthFrames: 44_100, mimeType: "audio/wav" };
    const own = await t.mutation(api.sources.addAudio, {
      projectId: project.projectId,
      label: "own",
      ...audio,
    });
    const foreign = await t.mutation(api.sources.addAudio, {
      projectId: other.projectId,
      label: "foreign",
      ...audio,
    });
    const text = await t.mutation(api.sources.addText, {
      projectId: project.projectId,
      text: "a phrase",
    });
    const takeOf = (sourceId: SourceId): Take => ({
      id: "take-1" as TakeId,
      sourceId,
      startTick: tick(960),
      trimStart: sampleFrame(0),
      trimEnd: sampleFrame(22_050),
      gainDb: db(-3),
      muted: false,
    });
    const mix = { backingId: null, backingGainDb: db(-6), takes: [takeOf(own)], limiter: true };
    const update = (takes: Take[]) =>
      t.mutation(api.mix.update, { projectId: project.projectId, mix: { ...mix, takes } });

    expect(await update([takeOf(own)])).toEqual({ ok: true, value: null });
    for (const rejected of [foreign, text]) {
      expect(await update([takeOf(rejected)])).toEqual({
        ok: false,
        error: { kind: "invalid-take-source", takeId: "take-1", sourceId: rejected },
      });
    }
    expect((await load(t, project)).project.mix).toEqual(mix);

    for (const [field, value] of [
      ["startTick", Number.NaN],
      ["trimStart", -1],
      ["trimEnd", 0],
      ["gainDb", 400],
    ] as const) {
      expect(await update([{ ...takeOf(own), [field]: value }])).toEqual({
        ok: false,
        error: { kind: "invalid-take-value", takeId: "take-1", field },
      });
    }
    expect((await load(t, project)).project.mix).toEqual(mix);
  });
});
