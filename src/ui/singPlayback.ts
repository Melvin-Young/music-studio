import { singCues } from "../domain/singCues";
import { playSong } from "./audio/engine";
import type { WorkspaceJob } from "./data/repository";
import type { WorkspaceState } from "./state/workspace";

export function playSungTake(state: WorkspaceState, job: WorkspaceJob) {
  const version = state.history.versions[job.lyricVersionId];
  if (job.state !== "succeeded" || !job.resultUrl || !version) return;
  return playSong(
    job.resultUrl,
    version.snapshot,
    singCues(version.snapshot, job.take?.match.transcript ?? []),
  );
}
