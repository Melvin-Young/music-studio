import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { SourceId, TakeId } from "../domain/ids.ts";
import { playbackMix } from "../domain/MixArrangement.ts";
import type { FrameRange, SourceRef } from "../domain/sources.ts";
import { playSource, resetTransport, updateLiveMix } from "./audio/engine.ts";
import { Dock } from "./components/Dock.tsx";
import { Icon } from "./components/Icon.tsx";
import { StageShell } from "./components/StageShell.tsx";
import { WorkspaceHeader } from "./components/WorkspaceHeader.tsx";
import type { ProjectRepository, ProjectSummary } from "./data/repository.ts";
import { LyricsTab } from "./lyrics/LyricsTab.tsx";
import { MixTab } from "./MixTab.tsx";
import { useRecorder } from "./recording.ts";
import { SingLyricsPlayback } from "./SingLyricsPlayback";
import { SingTab } from "./SingTab.tsx";
import { SoundsTab } from "./SoundsTab.tsx";
import { SourcesTab } from "./SourcesTab.tsx";
import { selectedSongSource } from "./state/MixArrangement.ts";
import type { WorkspaceStore } from "./state/store.ts";
import { audioSources, type Tab, type WorkspaceState } from "./state/workspace.ts";
import { type AssistMode, readView, writeView } from "./viewMemory.ts";

export interface WorkspaceProps {
  store: WorkspaceStore;
  repo: ProjectRepository;
  onOpenProject: (song: Pick<ProjectSummary, "id" | "title">) => void;
  onNewSong: () => void;
}

export const useWorkspaceState = (store: WorkspaceStore): WorkspaceState =>
  useSyncExternalStore(store.subscribe, store.getState);

export function Workspace({ store, repo, onOpenProject, onNewSong }: WorkspaceProps) {
  const state = useWorkspaceState(store);
  const recorder = useRecorder(store);
  const playState = useMemo(() => {
    const song = selectedSongSource(state.mix, state.jobs);
    return song
      ? { ...state, mix: playbackMix(state.mix), sources: [...state.sources, song] }
      : state;
  }, [state]);
  const { projectId, tab, selectedLineId, mix } = state;
  // Mix highlights the take just added from Sources, once; leaving Mix forgets it.
  const [addedTakeId, setAddedTakeId] = useState<TakeId | null>(null);
  // Sources highlights the source a lyric line came from; leaving Sources forgets it.
  const [shownSourceId, setShownSourceId] = useState<SourceId | null>(null);

  const [shownRange, setShownRange] = useState<FrameRange>();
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
  useEffect(() => resetTransport, []);

  useEffect(() => {
    const current = store.getState();
    const song = selectedSongSource(mix, current.jobs);
    const sources = audioSources(current);
    if (song) sources.push(song);
    updateLiveMix(playbackMix(mix), sources);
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
    setShownRange(ref.range && "start" in ref.range ? ref.range : undefined);
    navigate("sources");
    if (source.kind === "audio" && ref.range && "start" in ref.range) {
      void playSource(source, ref.range);
    }
  };

  return (
    <StageShell
      header={
        <WorkspaceHeader
          state={playState}
          store={store}
          repo={repo}
          onOpenProject={onOpenProject}
          onNewSong={onNewSong}
        />
      }
      dock={<Dock state={playState} recorder={recorder} onNavigate={navigate} />}
    >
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
          <SingLyricsPlayback>
            <LyricsTab
              assistMode={assistMode}
              onAssistMode={setAssistMode}
              store={store}
              state={state}
              onShowSource={showSource}
            />
          </SingLyricsPlayback>
        )}
        {tab === "sources" && (
          <SourcesTab
            repo={repo}
            store={store}
            state={state}
            recorder={recorder}
            shownSourceId={shownSourceId}
            shownRange={shownRange}
            onAddedToMix={(takeId) => {
              setAddedTakeId(takeId);
              navigate("mix");
            }}
          />
        )}
        {tab === "sounds" && <SoundsTab store={store} state={state} />}
        {tab === "mix" && (
          <MixTab
            recorder={recorder}
            store={store}
            state={playState}
            addedTakeId={addedTakeId}
            onNavigate={navigate}
          />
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
    </StageShell>
  );
}

function TabPanel({ tab, children }: { tab: Tab; children: React.ReactNode }) {
  return (
    <div className="panel-host" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
      {children}
    </div>
  );
}
