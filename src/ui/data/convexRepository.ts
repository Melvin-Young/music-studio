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

type StoredWorkspace = NonNullable<FunctionReturnType<typeof api.projects.get>>;

/**
 * The local backend hands out URLs on the host it was configured with. A phone reaching the
 * page over the tailnet cannot resolve that host, but the backend listens on every interface,
 * so the same port on the page's own host reaches it.
 */
export function reachableFrom(pageHostname: string): (url: string) => string {
  if (pageHostname === "localhost" || pageHostname === "127.0.0.1") return (url) => url;
  return (raw) => {
    const url = new URL(raw);
    url.hostname = pageHostname;
    return url.href;
  };
}

function toWorkspace(
  stored: StoredWorkspace,
  reachable: (url: string) => string,
): ProjectWorkspace {
  const { id, title, createdAt, updatedAt, headLyricVersionId, mix } = stored.project;
  return {
    project: { id, title, createdAt, updatedAt, headLyricVersionId, mix },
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

/** The workspace's repository over the Convex deployment at `deploymentUrl`. */
export function createConvexRepository(
  deploymentUrl: string,
  pageHostname: string,
): ProjectRepository {
  const reachable = reachableFrom(pageHostname);
  const client = new ConvexClient(new URL(reachable(deploymentUrl)).origin);

  return {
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

    async addAudioSource({ projectId, bytes, mimeType, sampleRate, lengthFrames, label }) {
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

    subscribe(projectId, listener) {
      return client.onUpdate(api.projects.get, { projectId }, (stored) => {
        if (stored !== null) listener(toWorkspace(stored, reachable));
      });
    },
  };
}
