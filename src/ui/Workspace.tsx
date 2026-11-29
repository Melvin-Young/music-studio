import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BACKINGS } from "../audio/backings/catalog.ts";
import type { ProjectId, SourceId, TakeId } from "../domain/ids.ts";
import type { SourceRef } from "../domain/sources.ts";
import { playSource, stop, updateLiveMix } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { Dock } from "./Dock.tsx";
import type { ProjectRepository, ProjectSummary, WorkspaceAudioSource } from "./data/repository.ts";
import { LyricsTab } from "./lyrics/LyricsTab.tsx";
import { MixTab } from "./MixTab.tsx";
import { useRecorder } from "./recording.ts";
import { SingTab } from "./SingTab.tsx";
import { SoundsTab } from "./SoundsTab.tsx";
import { SourcesTab } from "./SourcesTab.tsx";
import type { WorkspaceStore } from "./state/store.ts";
import type { SaveState, Tab, WorkspaceState } from "./state/workspace.ts";
import { type AssistMode, readView, writeView } from "./viewMemory.ts";

export interface WorkspaceProps {
  store: WorkspaceStore;
  repo: ProjectRepository;
  onOpenProject: (id: ProjectId) => void;
  onNewSong: () => void;
}

export const useWorkspaceState = (store: WorkspaceStore): WorkspaceState =>
  useSyncExternalStore(store.subscribe, store.getState);

export const audioSources = (state: WorkspaceState): WorkspaceAudioSource[] =>
  state.sources.filter((s): s is WorkspaceAudioSource => s.kind === "audio");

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

export function Workspace({ store, repo, onOpenProject, onNewSong }: WorkspaceProps) {
  const state = useWorkspaceState(store);
  const recorder = useRecorder(store);
  const { projectId, tab, selectedLineId, mix } = state;
  // Mix highlights the take just added from Sources, once; leaving Mix forgets it.
  const [addedTakeId, setAddedTakeId] = useState<TakeId | null>(null);
  // Sources highlights the source a lyric line came from; leaving Sources forgets it.
  const [shownSourceId, setShownSourceId] = useState<SourceId | null>(null);

  const [assistMode, setAssistMode] = useState<AssistMode>(() => readView(projectId).assistMode);
  useEffect(
    () => writeView(projectId, { tab, selectedLineId, assistMode }),
    [projectId, tab, selectedLineId, assistMode],
  );

  useEffect(() => {
    if (tab !== "mix") setAddedTakeId(null);
    if (tab !== "sources") setShownSourceId(null);
  }, [tab]);

  // Playback is a page-wide singleton; a song switch remounts Workspace and must not inherit it.
  useEffect(() => stop, []);

  useEffect(() => {
    updateLiveMix(mix, audioSources(store.getState()));
  }, [mix, store]);

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") store.flush();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [store]);

  const navigate = (next: Tab) => store.dispatch({ kind: "navigate", tab: next });

  const showSource = (ref: SourceRef) => {
    const source = state.sources.find((s) => s.id === ref.sourceId);
    if (!source) return;
    setShownSourceId(source.id);
    navigate("sources");
    if (source.kind === "audio" && ref.range && "start" in ref.range) {
      void playSource(source, ref.range);
    }
  };

  return (
    <div className="workspace" data-stage={tab === "lyrics"}>
      <Header
        state={state}
        store={store}
        repo={repo}
        onOpenProject={onOpenProject}
        onNewSong={onNewSong}
      />
      <div className="panel-wrap">
        {state.notice !== null && (
          <div className="notice" role="status">
            <p>{state.notice}</p>
            <button
              type="button"
              className="quiet"
              onClick={() => store.dispatch({ kind: "dismissNotice" })}
            >
              <Icon name="close" />
              <span className="visually-hidden">Dismiss</span>
            </button>
          </div>
        )}
        <TabPanel tab={tab}>
          {tab === "lyrics" && (
            <LyricsTab
              assistMode={assistMode}
              onAssistMode={setAssistMode}
              store={store}
              state={state}
              onShowSource={showSource}
            />
          )}
          {tab === "sources" && (
            <SourcesTab
              store={store}
              state={state}
              recorder={recorder}
              shownSourceId={shownSourceId}
              onAddedToMix={(takeId) => {
                setAddedTakeId(takeId);
                navigate("mix");
              }}
            />
          )}
          {tab === "sounds" && <SoundsTab store={store} state={state} />}
          {tab === "mix" && (
            <MixTab store={store} state={state} addedTakeId={addedTakeId} onNavigate={navigate} />
          )}
          {tab === "sing" && (
            <SingTab
              store={store}
              state={state}
              repo={repo}
              onRecordVocal={() => {
                recorder.start();
                navigate("sources");
              }}
            />
          )}
        </TabPanel>
      </div>
      <Dock state={state} recorder={recorder} onNavigate={navigate} />
    </div>
  );
}

function TabPanel({ tab, children }: { tab: Tab; children: React.ReactNode }) {
  return (
    <div className="panel-host" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
      {children}
    </div>
  );
}

function Header({
  state,
  store,
  repo,
  onOpenProject,
  onNewSong,
}: { state: WorkspaceState } & WorkspaceProps) {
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
      {state.tab === "lyrics" && <span className="song-art" aria-hidden="true" />}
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
        {state.tab === "lyrics" && backing && (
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
