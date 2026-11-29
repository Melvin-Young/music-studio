import { useEffect, useState, useSyncExternalStore } from "react";
import { BACKINGS } from "../../audio/backings/catalog.ts";
import { audition, playMix, stop, type TransportState, transport } from "../audio/engine.ts";
import { formatClock, type Recorder } from "../recording.ts";
import { playSungTake } from "../singPlayback";
import { audioSources, type Tab, type WorkspaceState } from "../state/workspace.ts";
import { Icon } from "./Icon.tsx";
import { TabBar } from "./TabBar.tsx";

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
  return playing ? position : transport.getState().cursor;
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
    case "song":
      return "Sung take";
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

  const song =
    (state.tab === "lyrics" || state.tab === "sing") &&
    state.jobs.find(
      (job) => job.id === state.currentJobId && job.state === "succeeded" && job.resultUrl,
    );
  const playLabel =
    song && playing.target === null ? "Current song" : nowPlayingLabel(playing, state);
  const play = () => {
    if (song) void playSungTake(state, song);
    else if (inSounds && state.mix.backingId) void audition(state.mix.backingId);
    else void playMix(state.mix, audioSources(state));
  };

  return (
    <nav className="dock" aria-label="Workspace">
      <div className="playback-track" aria-hidden="true">
        <span
          style={{
            transform: `scaleX(${playing.duration > 0 ? position / playing.duration : 0})`,
          }}
        />
      </div>
      <div className="transport">
        {playing.target === null ? (
          <button
            type="button"
            className="play-control"
            onClick={play}
            disabled={!canPlayMix && !song}
          >
            <Icon name="play" />
            <span className="visually-hidden">Play {playLabel}</span>
          </button>
        ) : (
          <button type="button" className="play-control" onClick={stop}>
            <Icon name="stop" />
            <span className="visually-hidden">Stop</span>
          </button>
        )}
        <span className="what">
          {playing.loading ? "Preparing…" : playLabel}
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
          <span className="visually-hidden">
            {recording ? `Stop ${formatClock(recorder.elapsedMs / 1000)}` : "Record"}
          </span>
        </button>
      </div>
      <TabBar selected={state.tab} onNavigate={onNavigate} />
    </nav>
  );
}
