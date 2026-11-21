import {
  db,
  type JobId,
  type LyricVersionId,
  type ProjectId,
  type SourceId,
} from "../../domain/ids.ts";
import { type GenerationJob, type JobEvent, queuedJob, transition } from "../../domain/jobs.ts";
import type { LyricVersion } from "../../domain/lyrics.ts";
import type { Source } from "../../domain/sources.ts";
import type {
  HeadResult,
  ProjectRecord,
  ProjectRepository,
  ProjectWorkspace,
  WorkspaceJob,
  WorkspaceSource,
} from "./repository.ts";

/** Where the memory repository keeps its document and recordings between page loads. */
export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

interface StoredProject {
  project: ProjectRecord;
  lyricVersions: LyricVersion[];
  sources: Source[];
  jobs: GenerationJob[];
}

const DOC_KEY = "projects";
const blobKey = (storageId: string) => `blob:${storageId}`;

/** Matches the backend without a provider key: the job starts, then fails as unconfigured. */
const JOB_START_MS = 400;
const JOB_FAIL_MS = 1200;
const UNCONFIGURED: JobEvent = {
  kind: "fail",
  failure: { reason: "provider_unconfigured", detail: "GEMINI_API_KEY is not set" },
};

const mintId = <Branded extends string>(): Branded => crypto.randomUUID() as Branded;

export function mapStore(): KeyValueStore {
  const entries = new Map<string, unknown>();
  return {
    get: async (key) => entries.get(key),
    set: async (key, value) => {
      entries.set(key, value);
    },
  };
}

export function indexedDbStore(name: string): KeyValueStore {
  const STORE = "kv";
  // lib is ES2023, so Promise.withResolvers is not available.
  const opened = new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const run = async <T>(
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const database = await opened;
    return new Promise<T>((resolve, reject) => {
      const request = op(database.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  };
  return {
    get: (key) => run("readonly", (store) => store.get(key)),
    set: async (key, value) => {
      await run("readwrite", (store) => store.put(value, key));
    },
  };
}

export interface MemoryRepositoryOptions {
  /** Scales the simulated job lifecycle; tests pass 0. */
  jobDelayScale?: number;
}

export function createMemoryRepository(
  store: KeyValueStore,
  options: MemoryRepositoryOptions = {},
): ProjectRepository {
  const delayScale = options.jobDelayScale ?? 1;
  const listeners = new Map<ProjectId, Set<(workspace: ProjectWorkspace) => void>>();
  const urls = new Map<string, string>();
  let writes: Promise<void> = Promise.resolve();

  const loaded: Promise<StoredProject[]> = (async () => {
    const doc = ((await store.get(DOC_KEY)) as StoredProject[] | undefined) ?? [];
    // Job timers die with the page; a job left mid-flight converges to where it would have ended.
    for (const entry of doc) {
      entry.jobs = entry.jobs.map((job) => {
        const failed = transition(job, UNCONFIGURED);
        return failed.ok ? failed.value : job;
      });
    }
    return doc;
  })();

  const find = async (projectId: ProjectId): Promise<StoredProject> => {
    const entry = (await loaded).find((p) => p.project.id === projectId);
    if (!entry) throw new Error(`project ${projectId} not found`);
    return entry;
  };

  const urlFor = async (storageId: string): Promise<string | null> => {
    const cached = urls.get(storageId);
    if (cached) return cached;
    const blob = await store.get(blobKey(storageId));
    if (!(blob instanceof Blob)) return null;
    const url = URL.createObjectURL(blob);
    urls.set(storageId, url);
    return url;
  };

  const view = async (entry: StoredProject): Promise<ProjectWorkspace> => ({
    project: structuredClone(entry.project),
    lyricVersions: [...entry.lyricVersions],
    sources: await Promise.all(
      entry.sources.map(
        async (source): Promise<WorkspaceSource> =>
          source.kind === "audio" ? { ...source, url: await urlFor(source.storageId) } : source,
      ),
    ),
    jobs: await Promise.all(
      entry.jobs.map(
        async (job): Promise<WorkspaceJob> =>
          job.state === "succeeded"
            ? { ...job, resultUrl: await urlFor(job.resultStorageId) }
            : job,
      ),
    ),
  });

  /** Persists the document, then hands subscribers of `projectId` the fresh workspace. */
  const changed = async (projectId: ProjectId | null): Promise<void> => {
    const snapshot = structuredClone(await loaded);
    writes = writes.then(() => store.set(DOC_KEY, snapshot));
    await writes;
    const subscribers = projectId === null ? undefined : listeners.get(projectId);
    if (!subscribers || subscribers.size === 0 || projectId === null) return;
    const workspace = await view(await find(projectId));
    for (const listener of subscribers) listener(workspace);
  };

  const touch = (entry: StoredProject) => {
    entry.project.updatedAt = Date.now();
  };

  /** A job that already left the state the event needs is left as it is. */
  const applyJobEvent = async (jobId: JobId, event: JobEvent) => {
    for (const entry of await loaded) {
      const index = entry.jobs.findIndex((j) => j.id === jobId);
      const job = entry.jobs[index];
      if (!job) continue;
      const next = transition(job, event);
      if (!next.ok) return;
      entry.jobs[index] = next.value;
      await changed(entry.project.id);
      return;
    }
  };

  const moveHead = (
    entry: StoredProject,
    expectedHeadId: LyricVersionId,
    write: () => LyricVersionId,
  ): HeadResult => {
    if (entry.project.headLyricVersionId !== expectedHeadId) {
      return { kind: "conflict", currentHeadId: entry.project.headLyricVersionId };
    }
    const headId = write();
    entry.project.headLyricVersionId = headId;
    touch(entry);
    return { kind: "moved", headId };
  };

  return {
    async listProjects() {
      return (await loaded)
        .map(({ project: { id, title, createdAt, updatedAt } }) => ({
          id,
          title,
          createdAt,
          updatedAt,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async createProject({ title, initialVersion }) {
      if (initialVersion.parentId !== null) throw new Error("initial version has a parent");
      const id = mintId<ProjectId>();
      const now = Date.now();
      (await loaded).push({
        project: {
          id,
          title,
          createdAt: now,
          updatedAt: now,
          headLyricVersionId: initialVersion.id,
          mix: { backingId: null, backingGainDb: db(0), takes: [], limiter: true },
        },
        lyricVersions: [initialVersion],
        sources: [],
        jobs: [],
      });
      await changed(null);
      return id;
    },

    async renameProject({ projectId, title }) {
      const entry = await find(projectId);
      entry.project.title = title;
      touch(entry);
      await changed(projectId);
    },

    async getProject(projectId) {
      const entry = (await loaded).find((p) => p.project.id === projectId);
      return entry ? view(entry) : null;
    },

    async commitLyricVersion({ projectId, expectedHeadId, version, replacesHeadId }) {
      const entry = await find(projectId);
      const result = moveHead(entry, expectedHeadId, () => {
        const coalescing = replacesHeadId === expectedHeadId;
        const expectedParent = coalescing
          ? (entry.lyricVersions.find((v) => v.id === expectedHeadId)?.parentId ?? null)
          : expectedHeadId;
        if (version.parentId !== expectedParent) {
          throw new Error(`version ${version.id} does not descend from ${expectedParent}`);
        }
        entry.lyricVersions.push(version);
        const droppable =
          coalescing &&
          !entry.lyricVersions.some((v) => v.parentId === expectedHeadId) &&
          !entry.jobs.some((j) => j.lyricVersionId === expectedHeadId);
        if (droppable) {
          entry.lyricVersions = entry.lyricVersions.filter((v) => v.id !== expectedHeadId);
        }
        return version.id;
      });
      if (result.kind === "moved") await changed(projectId);
      return result;
    },

    async setHead({ projectId, expectedHeadId, versionId }) {
      const entry = await find(projectId);
      const result = moveHead(entry, expectedHeadId, () => {
        if (!entry.lyricVersions.some((v) => v.id === versionId)) {
          throw new Error(`version ${versionId} not found`);
        }
        return versionId;
      });
      if (result.kind === "moved") await changed(projectId);
      return result;
    },

    async addTextSource({ projectId, text }) {
      const entry = await find(projectId);
      const id = mintId<SourceId>();
      entry.sources.push({ kind: "text", id, text, createdAt: Date.now() });
      touch(entry);
      await changed(projectId);
      return id;
    },

    async addAudioSource({ projectId, bytes, mimeType, sampleRate, lengthFrames, label }) {
      const entry = await find(projectId);
      if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
        throw new Error(`invalid sample rate ${sampleRate}`);
      }
      const storageId = mintId<string>();
      await store.set(blobKey(storageId), bytes);
      const id = mintId<SourceId>();
      entry.sources.push({
        kind: "audio",
        id,
        storageId,
        sampleRate,
        lengthFrames,
        mimeType,
        label,
        createdAt: Date.now(),
      });
      touch(entry);
      await changed(projectId);
      return id;
    },

    async updateMix({ projectId, mix }) {
      const entry = await find(projectId);
      const audio = new Set(entry.sources.filter((s) => s.kind === "audio").map((s) => s.id));
      const stray = mix.takes.find((t) => !audio.has(t.sourceId));
      if (stray) throw new Error(`take ${stray.id} does not place an audio source of the project`);
      entry.project.mix = structuredClone(mix);
      touch(entry);
      await changed(projectId);
    },

    async submitJob({ projectId, lyricVersionId, direction }) {
      const entry = await find(projectId);
      if (!entry.lyricVersions.some((v) => v.id === lyricVersionId)) {
        throw new Error(`lyric version ${lyricVersionId} not found`);
      }
      const job = queuedJob({
        id: mintId<JobId>(),
        projectId,
        lyricVersionId,
        direction,
        createdAt: Date.now(),
      });
      entry.jobs.push(job);
      await changed(projectId);
      setTimeout(() => void applyJobEvent(job.id, { kind: "start" }), JOB_START_MS * delayScale);
      setTimeout(() => void applyJobEvent(job.id, UNCONFIGURED), JOB_FAIL_MS * delayScale);
      return job.id;
    },

    async cancelJob({ jobId }) {
      await applyJobEvent(jobId, { kind: "cancel" });
    },

    subscribe(projectId, listener) {
      const subscribers = listeners.get(projectId) ?? new Set();
      subscribers.add(listener);
      listeners.set(projectId, subscribers);
      return () => {
        subscribers.delete(listener);
      };
    },
  };
}
