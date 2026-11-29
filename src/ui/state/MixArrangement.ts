import type { Db, JobId, SampleFrame, TakeId, Tick } from "../../domain/ids.ts";
import type { SongLane } from "../../domain/MixArrangement.ts";
import type { Mix, Take } from "../../domain/mix.ts";
import type { WorkspaceAudioSource, WorkspaceJob } from "../data/repository.ts";

export type RenderedJob = Extract<WorkspaceJob, { state: "succeeded" }>;
export type RegionEdit =
  | { kind: "moveRegion"; startTick: Tick }
  | { kind: "setTrim"; trimStart: SampleFrame; trimEnd: SampleFrame }
  | { kind: "setSolo"; solo: boolean }
  | { kind: "setChain"; enabled: boolean };

export type ArrangementEdit =
  | { kind: "region"; takeId: TakeId; change: RegionEdit }
  | { kind: "selectSong"; jobId: JobId; lane: SongLane }
  | { kind: "selectPerformance" };

export function editRegion(take: Take, edit: RegionEdit): Take {
  switch (edit.kind) {
    case "moveRegion":
      return { ...take, startTick: edit.startTick };
    case "setTrim":
      return { ...take, trimStart: edit.trimStart, trimEnd: edit.trimEnd };
    case "setSolo":
      return { ...take, solo: edit.solo };
    case "setChain":
      return { ...take, vocalChain: edit.enabled };
  }
}

export function generatedSource(job: RenderedJob, lane: SongLane): WorkspaceAudioSource {
  return {
    kind: "audio",
    id: lane.take.sourceId,
    storageId: job.resultStorageId,
    url: job.resultUrl,
    label: job.direction || "Sung demo",
    createdAt: job.createdAt,
    mimeType: job.resultMimeType,
    sampleRate: lane.sampleRate,
    lengthFrames: lane.lengthFrames,
  };
}

export function selectedSongSource(mix: Mix, jobs: readonly WorkspaceJob[]) {
  const job = jobs.find((job) => job.id === mix.activeSong);
  const lane = job && mix.songLanes?.[job.id];
  return job?.state === "succeeded" && lane ? generatedSource(job, lane) : null;
}

export function newSongLane(
  job: RenderedJob,
  sampleRate: number,
  lengthFrames: SampleFrame,
): SongLane {
  return {
    sampleRate,
    lengthFrames,
    take: {
      id: job.take?.id ?? (job.id as string as TakeId),
      sourceId: `song-${job.id}` as WorkspaceAudioSource["id"],
      startTick: 0 as Tick,
      trimStart: 0 as SampleFrame,
      trimEnd: lengthFrames,
      gainDb: 0 as Db,
      muted: false,
    },
  };
}
