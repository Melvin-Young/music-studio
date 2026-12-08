import type { JobId, LyricVersionId, ProjectId, SampleFrame, SourceId } from "../../domain/ids.ts";
import type { GenerationJob } from "../../domain/jobs.ts";
import type { LyricVersion } from "../../domain/lyrics.ts";
import type { Mix } from "../../domain/mix.ts";
import type { AudioSource, TextSource } from "../../domain/sources.ts";

import type { SingRepository } from "./singRepository";

/**
 * The workspace's whole view of persistence. Each method maps 1:1 onto a Convex function
 * (projects.list/create/rename/get, lyrics.commit/setHead, sources.addText, sources.addAudio
 * after an upload, mix.update, jobs.submit/cancel); `convexRepository.ts` implements it, and
 * `memoryRepository.ts` is the in-process fake the store tests run against.
 */
export interface ProjectRepository extends SingRepository {
  sourceWork?: import("./sourcesRepository.ts").SourcesRepository;
  listProjects(): Promise<ProjectSummary[]>;
  /** `initialVersion` is the client-built root of the lyric history (`createHistory`). */
  createProject(input: { title: string; initialVersion: LyricVersion }): Promise<ProjectId>;
  renameProject(input: { projectId: ProjectId; title: string }): Promise<void>;
  /** Everything the workspace restores from, or null for an unknown id. */
  getProject(projectId: ProjectId): Promise<ProjectWorkspace | null>;

  /**
   * Appends a client-built version and moves head to it, only if head is still `expectedHeadId`.
   * `replacesHeadId` names a head that typing coalesced away; the store may drop it.
   */
  commitLyricVersion(input: {
    projectId: ProjectId;
    expectedHeadId: LyricVersionId;
    version: LyricVersion;
    replacesHeadId?: LyricVersionId;
  }): Promise<HeadResult>;
  /** Undo and redo: moves head to another stored version of the same project. */
  setHead(input: {
    projectId: ProjectId;
    expectedHeadId: LyricVersionId;
    versionId: LyricVersionId;
  }): Promise<HeadResult>;

  addTextSource(input: { projectId: ProjectId; text: string }): Promise<SourceId>;
  /** Stores the recording bytes, then registers the immutable source row. */
  addAudioSource(input: {
    projectId: ProjectId;
    bytes: Blob;
    mimeType: string;
    sampleRate: number;
    lengthFrames: SampleFrame;
    peaks?: number[];
    label: string;
  }): Promise<SourceId>;

  updateMix(input: { projectId: ProjectId; mix: Mix }): Promise<void>;

  submitJob(input: {
    requestId?: JobId;
    projectId: ProjectId;
    lyricVersionId: LyricVersionId;
    direction: string;
  }): Promise<JobId>;
  /** A job that already finished stays as it is. */
  cancelJob(input: { jobId: JobId }): Promise<void>;
  reviewJob(input: { jobId: JobId; decision: "accepted" | "rejected" }): Promise<void>;
  /** Whether the backend can generate singing; never exposes the key itself. */
  providerStatus(): Promise<{ configured: boolean }>;

  /** Calls `listener` with the fresh workspace after every change to the project; returns unsubscribe. */
  subscribe(projectId: ProjectId, listener: (workspace: ProjectWorkspace) => void): () => void;

  /** Calls `listener` now and whenever the server becomes reachable or unreachable; returns unsubscribe. */
  onReachability(listener: (reachable: boolean) => void): () => void;
}

export interface ProjectSummary {
  id: ProjectId;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectRecord extends ProjectSummary {
  currentJobId?: JobId;
  headLyricVersionId: LyricVersionId;
  mix: Mix;
}

/** `url` plays the stored recording; null when storage no longer has it. */
export type WorkspaceAudioSource = AudioSource & { url: string | null };
export type WorkspaceSource = TextSource | WorkspaceAudioSource;

type SucceededJob = Extract<GenerationJob, { state: "succeeded" }>;
/** A job as projects.get returns it: a succeeded job carries a playable result URL. */
export type WorkspaceJob =
  | Exclude<GenerationJob, { state: "succeeded" }>
  | (SucceededJob & { resultUrl: string | null });

export interface ProjectWorkspace {
  project: ProjectRecord;
  /** Every stored version, oldest first, so undo survives a reload. */
  lyricVersions: LyricVersion[];
  /** Oldest first. */
  sources: WorkspaceSource[];
  /** Oldest first. */
  jobs: WorkspaceJob[];
}

export type HeadResult =
  | { kind: "moved"; headId: LyricVersionId }
  /** Someone else moved head first; nothing was written. */
  | { kind: "conflict"; currentHeadId: LyricVersionId };
