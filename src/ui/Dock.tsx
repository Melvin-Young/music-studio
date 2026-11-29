import { useEffect, useState, useSyncExternalStore } from "react";
import { BACKINGS } from "../audio/backings/catalog.ts";
import { audition, playMix, stop, type TransportState, transport } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { formatClock, type Recorder } from "./recording.ts";
import { TABS, type Tab, type WorkspaceState } from "./state/workspace.ts";
import { audioSources } from "./Workspace.tsx";

const TAB_LABEL: Record<Tab, string> = {
  lyrics: "Lyrics",
  sources: "Sources",
  sounds: "Sounds",
  mix: "Mix",
  sing: "Sing",
};

export const useTransport = (): TransportState =>
  useSyncExternalStore(transport.subscribe, transport.getState);

/** Re-renders every animation frame while something plays, for position readouts. */
export function usePlayhead(playing: boolean): number {
  const [position, setPosition] = useState(0);
  useEffect(() => {
    if (!playing) {
      setPosition(0);
      return;
    }
    let frame = requestAnimationFrame(function step() {
      setPosition(transport.position());
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return position;
}

const nowPlayingLabel = (state: TransportState, workspace: WorkspaceState): string => {
  const target = state.target;
  if (target === null) {
    const backing = BACKINGS.find((b) => b.id === workspace.mix.backingId);
    return backing ? `Mix with ${backing.title}` : "Mix";
  }
  switch (target.kind) {
    case "audition":
      return `Audition: ${BACKINGS.find((b) => b.id === target.backingId)?.title ?? "backing"}`;
    case "mix":
      return "Mix";
    case "source": {
      const source = workspace.sources.find((s) => s.id === target.sourceId);
      return source?.kind === "audio" ? source.label : "Recording";
    }
    default: {
      const unreachable: never = target;
      return unreachable;
    }
  }
};

export function Dock({
  state,
  recorder,
  onNavigate,
}: {
  state: WorkspaceState;
  recorder: Recorder;
  onNavigate: (tab: Tab) => void;
}) {
  const playing = useTransport();
  const position = usePlayhead(playing.target !== null && !playing.loading);
  const recording = recorder.status.kind === "recording";
  const canPlayMix = state.mix.backingId !== null || state.mix.takes.length > 0;
  const inSounds = state.tab === "sounds" && state.mix.backingId !== null;

  const play = () => {
    if (inSounds && state.mix.backingId) void audition(state.mix.backingId);
    else void playMix(state.mix, audioSources(state));
  };

  return (
    <nav className="dock" aria-label="Workspace">
      {state.tab === "lyrics" && (
        <div className="playback-track" aria-hidden="true">
          <span
            style={{
              transform: `scaleX(${playing.duration > 0 ? position / playing.duration : 0})`,
            }}
          />
        </div>
      )}
      <div className="transport">
        {playing.target === null ? (
          <button type="button" className="play-control" onClick={play} disabled={!canPlayMix}>
            <Icon name="play" />
            <span className="visually-hidden">Play {nowPlayingLabel(playing, state)}</span>
          </button>
        ) : (
          <button type="button" className="play-control" onClick={stop}>
            <Icon name="stop" />
            <span className="visually-hidden">Stop</span>
          </button>
        )}
        <span className="what">
          {playing.loading ? "Preparing…" : nowPlayingLabel(playing, state)}
          {playing.error !== null && ` (could not play: ${playing.error})`}
        </span>
        <span className="position">
          <span className="visually-hidden">Position </span>
          {formatClock(position)}
          {playing.duration > 0 && ` / ${formatClock(playing.duration)}`}
        </span>
        <button
          type="button"
          className="record-button"
          aria-pressed={recording}
          disabled={recorder.status.kind === "starting" || recorder.status.kind === "saving"}
          onClick={() => {
            if (recording) return recorder.stop();
            onNavigate("sources");
            recorder.start();
          }}
        >
          <Icon name={recording ? "stop" : "mic"} />
          <span className={state.tab === "lyrics" ? "visually-hidden" : undefined}>
            {recording ? `Stop ${formatClock(recorder.elapsedMs / 1000)}` : "Record"}
          </span>
        </button>
      </div>
      <div className="tabs" role="tablist" aria-label="Workspace sections">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`tab-${tab}`}
            aria-controls={`panel-${tab}`}
            aria-selected={state.tab === tab}
            onClick={() => onNavigate(tab)}
          >
            {TAB_LABEL[tab]}
          </button>
        ))}
      </div>
    </nav>
  );
}
