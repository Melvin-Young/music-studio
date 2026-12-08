import { describe, expect, it, vi } from "vitest";
import type { BackingId, LineId, LyricVersionId } from "../../domain/ids.ts";
import { db } from "../../domain/ids.ts";
import { createHistory, fromText, headVersion } from "../../domain/lyrics.ts";
import { createMemoryRepository, mapStore } from "../data/memoryRepository.ts";
import { createWorkspaceStore } from "./store.ts";

const skyline = "skyline-drop" as BackingId;
const porch = "porch-light" as BackingId;

async function workspace() {
  const repo = createMemoryRepository(mapStore());
  const history = createHistory(
    fromText("", () => "line" as LineId),
    0,
    "version" as LyricVersionId,
  );
  const projectId = await repo.createProject({
    title: "Untitled",
    initialVersion: headVersion(history),
  });
  const initial = await repo.getProject(projectId);
  if (!initial) throw new Error("project was not created");
  const store = createWorkspaceStore(repo, initial, { tab: "sounds", selectedLineId: null });
  return { repo, projectId, store };
}

describe("Sounds backing undo", () => {
  it("restores only the previous backing after rapid selections and tab changes", async () => {
    const { repo, projectId, store } = await workspace();
    const choose = (backingId: BackingId) =>
      store.dispatch({ kind: "mix", edit: { kind: "setBacking", backingId } });
    choose(skyline);
    choose(porch);
    store.dispatch({ kind: "navigate", tab: "mix" });
    store.dispatch({ kind: "mix", edit: { kind: "setBackingGain", gainDb: db(-8) } });
    store.dispatch({ kind: "navigate", tab: "sounds" });
    store.dispatch({ kind: "undoBacking" });

    expect(store.getState().mix).toMatchObject({ backingId: skyline, backingGainDb: -8 });
    expect(store.getState().soundsBackingUndo).toBeNull();
    await vi.waitFor(() => expect(store.getState().save.kind).toBe("saved"));
    expect((await repo.getProject(projectId))?.project.mix).toMatchObject({
      backingId: skyline,
      backingGainDb: -8,
    });
    store.close();
  });

  it("can undo the first choice back to no backing", async () => {
    const { repo, projectId, store } = await workspace();
    store.dispatch({ kind: "mix", edit: { kind: "setBacking", backingId: skyline } });
    store.dispatch({ kind: "undoBacking" });
    await vi.waitFor(() => expect(store.getState().save.kind).toBe("saved"));
    expect((await repo.getProject(projectId))?.project.mix.backingId).toBeNull();
    store.close();
  });

  it("drops a pending undo when another session replaces the backing", async () => {
    const { repo, projectId, store } = await workspace();
    store.dispatch({ kind: "mix", edit: { kind: "setBacking", backingId: skyline } });
    await vi.waitFor(() => expect(store.getState().save.kind).toBe("saved"));
    await repo.updateMix({ projectId, mix: { ...store.getState().mix, backingId: porch } });
    store.dispatch({ kind: "undoBacking" });
    expect(store.getState().soundsBackingUndo).toBeNull();
    expect(store.getState().mix.backingId).toBe(porch);
    expect(store.getState().outbox).toEqual([]);
    store.close();
  });
});
