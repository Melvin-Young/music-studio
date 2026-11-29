import { useRef, useState } from "react";
import { BACKINGS } from "../../audio/backings/catalog.ts";
import type { ProjectId } from "../../domain/ids.ts";
import type { ProjectRepository, ProjectSummary } from "../data/repository.ts";
import type { WorkspaceStore } from "../state/store.ts";
import type { SaveState, WorkspaceState } from "../state/workspace.ts";
import { Icon } from "./Icon.tsx";

const saveText = (save: SaveState): string => {
  switch (save.kind) {
    case "saved":
      return "Saved";
    case "saving":
      return "Saving…";
    case "retrying":
      return `Not saved: ${save.reason}, retrying`;
    default: {
      const unreachable: never = save;
      return unreachable;
    }
  }
};

export function WorkspaceHeader({
  state,
  store,
  repo,
  onOpenProject,
  onNewSong,
}: {
  state: WorkspaceState;
  store: WorkspaceStore;
  repo: ProjectRepository;
  onOpenProject: (id: ProjectId) => void;
  onNewSong: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);

  const backing = BACKINGS.find((b) => b.id === state.mix.backingId);
  const commitTitle = (value: string) => {
    setEditing(false);
    const title = value.trim();
    if (title !== "" && title !== state.title) store.dispatch({ kind: "rename", title });
  };

  const openSwitcher = async () => {
    dialog.current?.showModal();
    setProjects(await repo.listProjects());
  };

  return (
    <header className="header">
      <span className="song-art" aria-hidden="true" />
      <div className="song-identity">
        {editing ? (
          <input
            className="title-input"
            aria-label="Song title"
            defaultValue={state.title}
            // biome-ignore lint/a11y/noAutofocus: the author just tapped the title to rename it.
            autoFocus
            onBlur={(e) => commitTitle(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTitle(e.currentTarget.value);
              if (e.key === "Escape") setEditing(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="title-button"
            aria-label={`Song title: ${state.title}. Tap to rename`}
            onClick={() => setEditing(true)}
          >
            {state.title}
          </button>
        )}
        {backing && (
          <span className="song-backing">
            {backing.title} · {backing.bpm} BPM
          </span>
        )}
      </div>
      <span className="save-state" role="status" data-kind={state.save.kind}>
        {saveText(state.save)}
      </span>
      <button type="button" className="quiet" onClick={() => void openSwitcher()}>
        <Icon name="list" />
        <span className="visually-hidden">Your songs</span>
      </button>
      <dialog ref={dialog} className="switcher" aria-label="Your songs">
        <div className="sheet-head">
          <h2>Your songs</h2>
          <button type="button" className="quiet" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
            <span className="visually-hidden">Close</span>
          </button>
        </div>
        <ul>
          {projects.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-current={p.id === state.projectId}
                onClick={() => {
                  dialog.current?.close();
                  if (p.id !== state.projectId) onOpenProject(p.id);
                }}
              >
                <span>{p.title}</span>
                <span className="meta">{new Date(p.updatedAt).toLocaleDateString()}</span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="primary"
          onClick={() => {
            dialog.current?.close();
            onNewSong();
          }}
        >
          New song
        </button>
      </dialog>
    </header>
  );
}
