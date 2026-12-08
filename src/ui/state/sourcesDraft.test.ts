import { expect, test } from "vitest";
import type { LineId, LyricVersionId } from "../../domain/ids";
import { commit, createHistory, fromText, headVersion, toText } from "../../domain/lyrics";
import { createMemoryRepository, mapStore } from "../data/memoryRepository";
import { acceptSourcesDraft } from "./sourcesDraft";
import { createWorkspaceStore } from "./store";

test("a source proposal cannot replace a newer lyric version on another device", async () => {
  const ids = {
    lineId: () => crypto.randomUUID() as LineId,
    versionId: () => crypto.randomUUID() as LyricVersionId,
  };
  const original = createHistory(fromText("Old words", ids.lineId), 0, ids.versionId());
  const repo = createMemoryRepository(mapStore());
  const project = await repo.createProject({
    title: "Song",
    initialVersion: headVersion(original),
  });
  const workspace = await repo.getProject(project);
  if (!workspace) throw Error("Project missing");
  const store = createWorkspaceStore(repo, workspace, { tab: "sources", selectedLineId: null });
  const updated = commit(
    original,
    { kind: "insertLines", afterLineId: null, text: "Another device's line" },
    1,
    ids,
  );
  if (!updated.ok) throw Error("Version missing");
  await repo.commitLyricVersion({
    projectId: project,
    expectedHeadId: original.headId,
    version: headVersion(updated.value),
  });
  await expect(
    acceptSourcesDraft(store, repo, {
      base: original.headId,
      replace: true,
      proposalId: "proposal",
      afterLineId: null,
      lines: [{ text: "New proposal", sourceRefs: [] }],
    }),
  ).rejects.toThrow("another device");
  expect(toText(headVersion(store.getState().history).snapshot)).toBe(
    "Another device's line\nOld words",
  );
  expect((await repo.getProject(project))?.lyricVersions).toHaveLength(2);
  store.close();
});
