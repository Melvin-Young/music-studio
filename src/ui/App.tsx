import { useCallback, useEffect, useRef, useState } from "react";
import type { LineId, LyricVersionId, ProjectId } from "../domain/ids.ts";
import { createHistory, fromText, headVersion } from "../domain/lyrics.ts";
import type { ProjectRepository } from "./data/repository.ts";
import { newId } from "./newId.ts";
import { createWorkspaceStore, type WorkspaceStore } from "./state/store.ts";
import { useServerReachable } from "./useServerReachable.ts";
import { lastProjectId, readView, rememberProject } from "./viewMemory.ts";
import { Workspace } from "./Workspace.tsx";

const UNREACHABLE = "Can't reach your songs right now. It opens as soon as the connection is back.";

/** Creates an empty song whose lyric history starts with one blank line. */
export async function createSong(repo: ProjectRepository): Promise<ProjectId> {
  const history = createHistory(
    fromText("", () => newId() as LineId),
    Date.now(),
    newId() as LyricVersionId,
  );
  return repo.createProject({ title: "Untitled song", initialVersion: headVersion(history) });
}

export function App({ repo }: { repo: ProjectRepository }) {
  const [store, setStore] = useState<WorkspaceStore | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** Title of the song being switched to; the current song stays usable meanwhile. */
  const [opening, setOpening] = useState<string | null>(null);
  const current = useRef<WorkspaceStore | null>(null);
  const latest = useRef(0);
  const booted = useRef(false);
  const reachable = useServerReachable(repo);

  const open = useCallback(
    async (requested: ProjectId | null, title: string | null = null) => {
      // Only the most recent tap opens; an earlier one that resolves late is dropped.
      const request = ++latest.current;
      setOpening(title);
      try {
        let workspace = requested === null ? null : await repo.getProject(requested);
        if (workspace === null) {
          const [latestSong] = await repo.listProjects();
          const id = latestSong?.id ?? (await createSong(repo));
          workspace = await repo.getProject(id);
        }
        if (request !== latest.current) return;
        if (workspace === null) throw new Error("the song could not be opened");
        const projectId = workspace.project.id;
        rememberProject(projectId);
        current.current?.close();
        current.current = createWorkspaceStore(repo, workspace, readView(projectId));
        setStore(current.current);
      } catch (error) {
        if (request === latest.current)
          setFailure(error instanceof Error ? error.message : String(error));
      } finally {
        if (request === latest.current) setOpening(null);
      }
    },
    [repo],
  );

  useEffect(() => {
    // StrictMode runs effects twice; a second boot would create a second empty song.
    if (booted.current) return;
    booted.current = true;
    void open(lastProjectId());
  }, [open]);

  if (failure !== null) {
    return (
      <div className="boot" role="alert">
        Could not open your songs: {failure}
      </div>
    );
  }
  if (store === null) {
    return (
      <div className="boot" role="status">
        {reachable ? "Opening your song…" : UNREACHABLE}
      </div>
    );
  }
  return (
    <>
      <Workspace
        key={store.getState().projectId}
        store={store}
        repo={repo}
        onOpenProject={(song) => void open(song.id, song.title)}
        onNewSong={async () => open(await createSong(repo))}
      />
      {opening !== null && (
        <div className="notice opening-notice" role="status">
          <p>
            Opening {opening}…{reachable ? "" : ` ${UNREACHABLE}`}
          </p>
        </div>
      )}
    </>
  );
}
