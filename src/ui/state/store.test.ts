import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LineId, LyricVersionId, ProjectId } from "../../domain/ids.ts";
import { createHistory, fromText, headVersion, toText } from "../../domain/lyrics.ts";
import { createMemoryRepository, type KeyValueStore, mapStore } from "../data/memoryRepository.ts";
import type { ProjectRepository, ProjectWorkspace } from "../data/repository.ts";
import { createWorkspaceStore, type WorkspaceStore } from "./store.ts";

const newId = () => crypto.randomUUID();

async function newProject(repo: ProjectRepository, text: string): Promise<ProjectWorkspace> {
  const history = createHistory(
    fromText(text, () => newId() as LineId),
    Date.now(),
    newId() as LyricVersionId,
  );
  const id = await repo.createProject({ title: "Untitled", initialVersion: headVersion(history) });
  const workspace = await repo.getProject(id);
  if (!workspace) throw new Error("created project missing");
  return workspace;
}

const open = (repo: ProjectRepository, workspace: ProjectWorkspace): WorkspaceStore =>
  createWorkspaceStore(repo, workspace, { tab: "lyrics", selectedLineId: null });

const sheet = (store: WorkspaceStore) => toText(headVersion(store.getState().history).snapshot);
const lineIds = (store: WorkspaceStore) => headVersion(store.getState().history).snapshot.order;

async function reopen(kv: KeyValueStore, projectId: ProjectId): Promise<ProjectWorkspace> {
  const workspace = await createMemoryRepository(kv).getProject(projectId);
  if (!workspace) throw new Error("project lost on reload");
  return workspace;
}

const headText = (workspace: ProjectWorkspace) => {
  const head = workspace.lyricVersions.find((v) => v.id === workspace.project.headLyricVersionId);
  if (!head) throw new Error("head version missing");
  return toText(head.snapshot);
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("workspace store", () => {
  it("sends a typing burst as one version after a pause and restores it on reload", async () => {
    const kv = mapStore();
    const repo = createMemoryRepository(kv);
    const workspace = await newProject(repo, "");
    const store = open(repo, workspace);
    const [lineId] = lineIds(store);
    if (!lineId) throw new Error("no line");

    for (const text of ["c", "ci", "cit", "city"]) {
      store.dispatch({ kind: "edit", command: { kind: "setLineText", lineId, text } });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(store.getState().save.kind).toBe("saving");
    expect(headText(await reopen(kv, workspace.project.id))).toBe("");

    await vi.advanceTimersByTimeAsync(700);
    expect(store.getState().save.kind).toBe("saved");
    const reloaded = await reopen(kv, workspace.project.id);
    expect(headText(reloaded)).toBe("city");
    expect(reloaded.lyricVersions).toHaveLength(2);
  });

  it("persists undo so a reload shows the undone text with the later version still stored", async () => {
    const kv = mapStore();
    const repo = createMemoryRepository(kv);
    const workspace = await newProject(repo, "first line");
    const store = open(repo, workspace);
    const [lineId] = lineIds(store);
    if (!lineId) throw new Error("no line");

    store.dispatch({ kind: "edit", command: { kind: "setLocked", lineId, locked: true } });
    store.dispatch({
      kind: "edit",
      command: { kind: "insertLines", afterLineId: lineId, text: "second" },
    });
    store.dispatch({ kind: "undo" });
    await vi.runAllTimersAsync();

    const reloaded = await reopen(kv, workspace.project.id);
    expect(headText(reloaded)).toBe("first line");
    expect(reloaded.lyricVersions.map((v) => toText(v.snapshot))).toContain("first line\nsecond");
  });

  it("rejects editing a locked line without writing anything", async () => {
    const repo = createMemoryRepository(mapStore());
    const store = open(repo, await newProject(repo, "keep me"));
    const [lineId] = lineIds(store);
    if (!lineId) throw new Error("no line");
    store.dispatch({ kind: "edit", command: { kind: "setLocked", lineId, locked: true } });
    await vi.runAllTimersAsync();

    const error = store.dispatch({
      kind: "edit",
      command: { kind: "setLineText", lineId, text: "changed" },
    });
    expect(error).toEqual({ kind: "line-locked", lineId });
    expect(sheet(store)).toBe("keep me");
    expect(store.getState().outbox).toEqual([]);
  });

  it("keeps the author's text when another session moved head first", async () => {
    const kv = mapStore();
    const repo = createMemoryRepository(kv);
    const workspace = await newProject(repo, "shared");
    const mine = open(repo, workspace);
    const theirs = open(repo, workspace);
    const [lineId] = lineIds(mine);
    if (!lineId) throw new Error("no line");

    theirs.dispatch({ kind: "edit", command: { kind: "setLineText", lineId, text: "theirs" } });
    await vi.runAllTimersAsync();
    mine.dispatch({ kind: "edit", command: { kind: "setLineText", lineId, text: "mine" } });
    await vi.runAllTimersAsync();

    expect(sheet(mine)).toBe("mine");
    expect(mine.getState().notice).not.toBeNull();
    expect(mine.getState().save.kind).toBe("saved");
    expect(headText(await reopen(kv, workspace.project.id))).toBe("mine");
    mine.dispatch({ kind: "undo" });
    expect(sheet(mine)).toBe("theirs");
  });

  it("reports a failed write as retrying and saves once the repository recovers", async () => {
    const kv = mapStore();
    const repo = createMemoryRepository(kv);
    const workspace = await newProject(repo, "");
    let down = true;
    const flaky: ProjectRepository = {
      ...repo,
      renameProject: (input) =>
        down ? Promise.reject(new Error("network down")) : repo.renameProject(input),
    };
    const store = open(flaky, workspace);

    store.dispatch({ kind: "rename", title: "Night drive" });
    await vi.advanceTimersByTimeAsync(10);
    expect(store.getState().save).toEqual({ kind: "retrying", reason: "network down" });

    down = false;
    await vi.runAllTimersAsync();
    expect(store.getState().save.kind).toBe("saved");
    expect((await reopen(kv, workspace.project.id)).project.title).toBe("Night drive");
  });

  it("shows a submitted job failing as unconfigured without a provider", async () => {
    const repo = createMemoryRepository(mapStore());
    const workspace = await newProject(repo, "sing this");
    const store = open(repo, workspace);
    const lyricVersionId = store.getState().history.headId;

    store.dispatch({
      kind: "write",
      write: { kind: "submitJob", lyricVersionId, direction: "soft folk" },
    });
    await vi.runAllTimersAsync();

    const [job] = store.getState().jobs;
    expect(job?.state).toBe("failed");
    expect(job?.state === "failed" && job.failure.reason).toBe("provider_unconfigured");
    expect(job?.lyricVersionId).toBe(lyricVersionId);
  });
});
