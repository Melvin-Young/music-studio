import type { LineId } from "../../domain/ids.ts";
import type { EditError } from "../../domain/lyrics.ts";
import type { HeadResult, ProjectRepository, ProjectWorkspace } from "../data/repository.ts";
import { newId as mintId } from "../newId.ts";
import {
  type Env,
  initialState,
  reduce,
  type Tab,
  type WorkspaceAction,
  type WorkspaceState,
  type Write,
} from "./workspace.ts";

export interface WorkspaceStore {
  getState(): WorkspaceState;
  subscribe(listener: () => void): () => void;
  /** Returns the edit error when a lyric command was rejected (for example a locked line). */
  dispatch(action: WorkspaceAction): EditError | null;
  /** Sends held typing now, e.g. when the page is hidden. */
  flush(): void;
  /** Stops following the repository; writes already queued still drain. */
  close(): void;
}

export interface StoreOptions {
  now?: () => number;
  newId?: () => string;
  /** First retry delay; doubles per consecutive failure up to `maxRetryMs`. */
  retryMs?: number;
  maxRetryMs?: number;
}

const reasonOf = (error: unknown): string => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  return error instanceof Error ? error.message : String(error);
};

/**
 * Owns one project's WorkspaceState and drains its outbox into the repository in order:
 * one write in flight, typing held for a pause, failures retried with backoff, head conflicts
 * resolved by reloading and keeping the author's text.
 */
export function createWorkspaceStore(
  repo: ProjectRepository,
  workspace: ProjectWorkspace,
  view: { tab: Tab; selectedLineId: LineId | null },
  options: StoreOptions = {},
): WorkspaceStore {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? mintId;
  const retryMs = options.retryMs ?? 1000;
  const maxRetryMs = options.maxRetryMs ?? 15_000;
  const env = (): Env => ({ now: now(), newId });

  let state = initialState(workspace, view);
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const dispatch = (action: WorkspaceAction): EditError | null => {
    const result = reduce(state, action, env());
    if (result.state !== state) {
      state = result.state;
      for (const listener of listeners) listener();
    }
    pump();
    return result.error;
  };

  const send = async (write: Write): Promise<HeadResult | null> => {
    const projectId = state.projectId;
    switch (write.kind) {
      case "commit":
        return repo.commitLyricVersion({
          projectId,
          expectedHeadId: write.expectedHeadId,
          version: write.version,
          ...(write.replacesHeadId ? { replacesHeadId: write.replacesHeadId } : {}),
        });
      case "setHead":
        return repo.setHead({
          projectId,
          expectedHeadId: write.expectedHeadId,
          versionId: write.versionId,
        });
      case "rename":
        await repo.renameProject({ projectId, title: write.title });
        return null;
      case "mix":
        await repo.updateMix({ projectId, mix: write.mix });
        return null;
      case "addText":
        await repo.addTextSource({ projectId, text: write.text });
        return null;
      case "addAudio": {
        const sourceId = await repo.addAudioSource({
          projectId,
          bytes: write.bytes,
          mimeType: write.mimeType,
          sampleRate: write.sampleRate,
          lengthFrames: write.lengthFrames,
          ...(write.peaks ? { peaks: write.peaks } : {}),
          label: write.label,
        });
        if (write.placement !== undefined)
          dispatch({
            kind: "mix",
            edit: {
              kind: "addTake",
              sourceId,
              startTick: write.placement,
              lengthFrames: write.lengthFrames,
            },
          });
        return null;
      }
      case "submitJob":
        await repo.submitJob({
          requestId: write.requestId,
          projectId,
          lyricVersionId: write.lyricVersionId,
          direction: write.direction,
        });
        return null;
      case "cancelJob":
        await repo.cancelJob({ jobId: write.jobId });
        return null;
      case "reviewJob":
        await repo.reviewJob({ jobId: write.jobId, decision: write.decision });
        return null;
      default: {
        const unreachable: never = write;
        return unreachable;
      }
    }
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      pump();
    }, delay);
  };

  function pump() {
    if (state.sending) return;
    const write = state.outbox[0];
    if (!write) return;
    const wait = state.holdUntil - now();
    if (wait > 0) return schedule(wait);
    clearTimeout(timer);
    dispatch({ kind: "sendStarted" });
    void (async () => {
      try {
        const result = await send(write);
        if (result?.kind === "conflict") {
          const fresh = await repo.getProject(state.projectId);
          if (!fresh) throw new Error("project no longer exists");
          failures = 0;
          dispatch({ kind: "conflict", workspace: fresh });
          return;
        }
        failures = 0;
        dispatch({ kind: "sendSucceeded" });
      } catch (error) {
        failures += 1;
        const backoff = Math.min(maxRetryMs, retryMs * 2 ** (failures - 1));
        dispatch({ kind: "sendFailed", reason: reasonOf(error), retryAt: now() + backoff });
      }
    })();
  }

  const unsubscribe = repo.subscribe(workspace.project.id, (fresh) =>
    dispatch({ kind: "server", workspace: fresh }),
  );

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch,
    flush() {
      state = { ...state, holdUntil: 0 };
      pump();
    },
    close() {
      unsubscribe();
      state = { ...state, holdUntil: 0 };
      pump();
    },
  };
}
