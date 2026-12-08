import { ConvexClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api.js";
import type { Id } from "../../../convex/_generated/dataModel.js";
import type {
  HeadResult,
  ProjectRepository,
  ProjectWorkspace,
  WorkspaceJob,
  WorkspaceSource,
} from "./repository.ts";
import { sourcesRepository } from "./sourcesRepository.ts";

type StoredWorkspace = NonNullable<FunctionReturnType<typeof api.projects.get>>;

/**
 * The page reaches Convex through the dev server's proxy on its own origin, which works from
 * any host and over HTTPS. The backend still hands out file URLs on the address it was
 * configured with, so those keep their path and move to the page origin.
 */
function onOrigin(pageOrigin: string): (url: string) => string {
  return (raw) => {
    const { pathname, search } = new URL(raw);
    return new URL(`${pathname}${search}`, pageOrigin).href;
  };
}

function toWorkspace(
  stored: StoredWorkspace,
  reachable: (url: string) => string,
): ProjectWorkspace {
  const { id, title, createdAt, updatedAt, headLyricVersionId, mix } = stored.project;
  return {
    project: {
      id,
      title,
      createdAt,
      updatedAt,
      headLyricVersionId,
      mix,
      ...(stored.project.currentJobId ? { currentJobId: stored.project.currentJobId } : {}),
    },
    lyricVersions: stored.lyricVersions,
    sources: stored.sources.map((source): WorkspaceSource => {
      if (source.kind === "text") {
        const { projectId: _projectId, ...text } = source;
        return text;
      }
      const { projectId: _projectId, url, ...audio } = source;
      return { ...audio, url: url === null ? null : reachable(url) };
    }),
    jobs: stored.jobs.map(
      (job): WorkspaceJob =>
        job.state === "succeeded"
          ? { ...job, resultUrl: job.resultUrl === null ? null : reachable(job.resultUrl) }
          : job,
    ),
  };
}

function parseUploadResponse(body: unknown): Id<"_storage"> {
  if (
    typeof body === "object" &&
    body !== null &&
    "storageId" in body &&
    typeof body.storageId === "string"
  ) {
    return body.storageId as Id<"_storage">;
  }
  throw new Error("upload response carried no storageId");
}

/** The workspace's repository over the Convex deployment proxied at `pageOrigin`. */
export function createConvexRepository(pageOrigin: string): ProjectRepository {
  const reachable = onOrigin(pageOrigin);
  const client = new ConvexClient(pageOrigin);

  return {
    sourceWork: sourcesRepository(client),
    async listProjects() {
      const projects = await client.query(api.projects.list, {});
      return projects.map(({ id, title, createdAt, updatedAt }) => ({
        id,
        title,
        createdAt,
        updatedAt,
      }));
    },

    createProject: (input) => client.mutation(api.projects.create, input),

    async renameProject(input) {
      await client.mutation(api.projects.rename, input);
    },

    async getProject(projectId) {
      const stored = await client.query(api.projects.get, { projectId });
      return stored === null ? null : toWorkspace(stored, reachable);
    },

    onReachability(listener) {
      listener(client.connectionState().isWebSocketConnected);
      return client.subscribeToConnectionState((state) => listener(state.isWebSocketConnected));
    },

    async commitLyricVersion(input): Promise<HeadResult> {
      const result = await client.mutation(api.lyrics.commit, input);
      if (result.ok) return { kind: "moved", headId: result.value.headId };
      const error = result.error;
      switch (error.kind) {
        case "head-conflict":
          return { kind: "conflict", currentHeadId: error.currentHeadId };
        case "parent-mismatch":
        case "version-exists":
        case "not-coalescible":
          throw new Error(`lyrics.commit rejected version ${input.version.id}: ${error.kind}`);
        default: {
          const unreachable: never = error;
          return unreachable;
        }
      }
    },

    async setHead(input): Promise<HeadResult> {
      const result = await client.mutation(api.lyrics.setHead, input);
      if (result.ok) return { kind: "moved", headId: result.value.headId };
      const error = result.error;
      switch (error.kind) {
        case "head-conflict":
          return { kind: "conflict", currentHeadId: error.currentHeadId };
        case "version-not-found":
          throw new Error(`lyrics.setHead: version ${error.versionId} not found`);
        default: {
          const unreachable: never = error;
          return unreachable;
        }
      }
    },

    addTextSource: (input) => client.mutation(api.sources.addText, input),

    async addAudioSource({ projectId, bytes, mimeType, sampleRate, lengthFrames, label, peaks }) {
      const uploadUrl = await client.mutation(api.sources.generateUploadUrl, {});
      const response = await fetch(reachable(uploadUrl), {
        method: "POST",
        headers: { "Content-Type": mimeType },
        body: bytes,
      });
      if (!response.ok) throw new Error(`upload failed: HTTP ${response.status}`);
      const storageId = parseUploadResponse(await response.json());
      return client.mutation(api.sources.addAudio, {
        projectId,
        storageId,
        sampleRate,
        lengthFrames,
        ...(peaks ? { peaks } : {}),
        mimeType,
        label,
      });
    },

    async updateMix(input) {
      const result = await client.mutation(api.mix.update, input);
      if (!result.ok) throw new Error(`mix.update rejected: ${result.error.kind}`);
    },

    async submitJob(input) {
      const result = await client.mutation(api.jobs.submit, input);
      if (!result.ok) throw new Error(`jobs.submit rejected: ${result.error.kind}`);
      return result.value;
    },

    async cancelJob(input) {
      // A job that already finished rejects the cancel and stays as it is.
      await client.mutation(api.jobs.cancel, input);
    },

    watchSing: (projectId, listener, onError) =>
      client.onUpdate(api.sing.status, { projectId }, listener, onError),
    proposeLyrics: (input) => client.mutation(api.sing.propose, input),
    acceptLyrics: (input) => client.mutation(api.sing.accept, input),
    providerStatus: () => client.query(api.jobs.providerStatus, {}),
    async reviewJob(input) {
      await client.mutation(api.jobs.review, input);
    },

    subscribe(projectId, listener) {
      return client.onUpdate(api.projects.get, { projectId }, (stored) => {
        if (stored !== null) listener(toWorkspace(stored, reachable));
      });
    },
  };
}
