import type { LineId, LyricVersionId } from "../../domain/ids";
import { commit, headVersion } from "../../domain/lyrics";
import type { SourceRef } from "../../domain/sources";
import type { ProjectRepository } from "../data/repository";
import { newId } from "../newId";
import type { WorkspaceStore } from "./store";

// Accept only against the exact lyric sheet the author reviewed. Ordinary typing
// can be rebased by the workspace, but a generated replacement needs fresh review.
export async function acceptSourcesDraft(
  store: WorkspaceStore,
  repo: ProjectRepository,
  input: {
    base: LyricVersionId;
    proposalId: string;
    replace: boolean;
    afterLineId: LineId | null;
    lines: { text: string; sourceRefs: SourceRef[] }[];
  },
) {
  const state = store.getState();
  if (state.history.headId !== input.base || state.save.kind !== "saved")
    throw new Error("Lyrics have changed. Review a proposal for the current version.");
  const result = commit(
    state.history,
    {
      kind: "applySourceLines",
      proposalId: input.proposalId,
      ...(input.replace ? { draftId: input.proposalId } : {}),
      afterLineId: input.afterLineId,
      lines: input.lines,
    },
    Date.now(),
    { lineId: () => newId() as LineId, versionId: () => newId() as LyricVersionId },
  );
  if (!result.ok) throw new Error("These lines could not be inserted.");
  const moved = await repo.commitLyricVersion({
    projectId: state.projectId,
    expectedHeadId: input.base,
    version: headVersion(result.value),
  });
  const workspace = await repo.getProject(state.projectId);
  if (!workspace) throw new Error("Could not refresh the song.");
  store.dispatch({ kind: "sourceDraftReviewed", base: input.base, workspace });
  if (moved.kind === "conflict")
    throw new Error("The lyrics changed on another device. Bring the sources together again.");
  if (store.getState().history.headId === moved.headId && store.getState().tab === "sources")
    store.dispatch({ kind: "navigate", tab: "lyrics" });
}
