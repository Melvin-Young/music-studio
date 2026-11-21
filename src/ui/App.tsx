import { useCallback, useEffect, useRef, useState } from "react";
import type { LineId, LyricVersionId, ProjectId } from "../domain/ids.ts";
import { createHistory, fromText, headVersion } from "../domain/lyrics.ts";
import type { ProjectRepository } from "./data/repository.ts";
import { createWorkspaceStore, type WorkspaceStore } from "./state/store.ts";
import { lastProjectId, readView, rememberProject } from "./viewMemory.ts";
import { Workspace } from "./Workspace.tsx";

const newId = () => crypto.randomUUID();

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
  const current = useRef<WorkspaceStore | null>(null);
  const booted = useRef(false);

  const open = useCallback(
    async (requested: ProjectId | null) => {
      try {
        let workspace = requested === null ? null : await repo.getProject(requested);
        if (workspace === null) {
          const [latest] = await repo.listProjects();
          const id = latest?.id ?? (await createSong(repo));
          workspace = await repo.getProject(id);
        }
        if (workspace === null) throw new Error("the song could not be opened");
        const projectId = workspace.project.id;
        rememberProject(projectId);
        current.current?.close();
        current.current = createWorkspaceStore(repo, workspace, readView(projectId));
        setStore(current.current);
      } catch (error) {
        setFailure(error instanceof Error ? error.message : String(error));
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
        Opening your song…
      </div>
    );
  }
  return (
    <Workspace
      key={store.getState().projectId}
      store={store}
      repo={repo}
      onOpenProject={(id) => void open(id)}
      onNewSong={async () => open(await createSong(repo))}
    />
  );
}
