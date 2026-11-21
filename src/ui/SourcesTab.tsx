import { useState, useSyncExternalStore } from "react";
import { PPQ, type TakeId, tick } from "../domain/ids.ts";
import { bpmOf, playSource, stop, transport } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import type { WorkspaceAudioSource } from "./data/repository.ts";
import { addRecording, formatClock, type Recorder } from "./recording.ts";
import type { WorkspaceStore } from "./state/store.ts";
import type { WorkspaceState } from "./state/workspace.ts";

const sixteenths = (seconds: number, bpm: number) =>
  Math.round((seconds * bpm * 4) / 60) * (PPQ / 4);

export function SourcesTab({
  store,
  state,
  recorder,
  onAddedToMix,
}: {
  store: WorkspaceStore;
  state: WorkspaceState;
  recorder: Recorder;
  onAddedToMix: (takeId: TakeId) => void;
}) {
  const [note, setNote] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const playing = useSyncExternalStore(transport.subscribe, transport.getState);
  const sources = [...state.sources].reverse();
  const recording = recorder.status.kind === "recording";
  const mixPlaying = playing.target?.kind === "mix";

  const addToMix = (source: WorkspaceAudioSource) => {
    const bpm = bpmOf(state.mix.backingId);
    const at = mixPlaying ? tick(sixteenths(transport.position(), bpm)) : tick(0);
    store.dispatch({
      kind: "mix",
      edit: {
        kind: "addTake",
        sourceId: source.id,
        startTick: at,
        lengthFrames: source.lengthFrames,
      },
    });
    const added = store.getState().mix.takes.at(-1);
    if (added) onAddedToMix(added.id);
  };

  return (
    <div className="panel">
      <h2>Capture</h2>
      <div className="row">
        <button
          type="button"
          className="record-button"
          aria-pressed={recording}
          disabled={recorder.status.kind === "starting" || recorder.status.kind === "saving"}
          onClick={recording ? recorder.stop : recorder.start}
        >
          <Icon name={recording ? "stop" : "mic"} />
          {recording ? "Stop recording" : "Record"}
        </button>
        <label className="file-button">
          Import audio
          <input
            type="file"
            accept="audio/*"
            aria-label="Import audio file"
            onChange={async (e) => {
              const input = e.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              setImportError(null);
              try {
                await addRecording(store, file, file.name);
              } catch {
                setImportError(`${file.name} isn't an audio file this browser can read.`);
              }
            }}
          />
        </label>
      </div>
      {recording && (
        <div className="row" role="status" aria-label="Recording">
          <span className="position">{formatClock(recorder.elapsedMs / 1000)}</span>
          <span className="meter-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, recorder.level * 140)}%` }} />
          </span>
        </div>
      )}
      {recorder.status.kind === "saving" && <p className="hint">Saving the recording…</p>}
      {recorder.status.kind === "idle" && recorder.status.error && (
        <p className="hint" role="alert">
          {recorder.status.error}
        </p>
      )}
      {importError && (
        <p className="hint" role="alert">
          {importError}
        </p>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const text = note.trim();
          if (text === "") return;
          store.dispatch({ kind: "write", write: { kind: "addText", text } });
          setNote("");
        }}
      >
        <textarea
          className="note"
          aria-label="Text note"
          placeholder="A phrase, an image, a title idea…"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
        <button type="submit" disabled={note.trim() === ""}>
          Add text note
        </button>
      </form>
      <p className="hint">
        Transcribing recordings and generating ideas need a provider, which isn't connected.
      </p>

      <h2>Captured</h2>
      {sources.length === 0 && (
        <p className="hint">Nothing captured yet. Record a hum or a line.</p>
      )}
      {sources.map((source) =>
        source.kind === "audio" ? (
          <div className="card" key={source.id}>
            <div className="row">
              {playing.target?.kind === "source" && playing.target.sourceId === source.id ? (
                <button type="button" onClick={stop}>
                  <Icon name="stop" />
                  <span className="visually-hidden">Stop {source.label}</span>
                </button>
              ) : (
                <button type="button" onClick={() => void playSource(source)}>
                  <Icon name="play" />
                  <span className="visually-hidden">Play {source.label}</span>
                </button>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="card-title">{source.label}</div>
                <div className="meta">
                  {formatClock(source.lengthFrames / source.sampleRate)} ·{" "}
                  {new Date(source.createdAt).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </div>
              </div>
            </div>
            <div className="add-to-mix">
              <button type="button" onClick={() => addToMix(source)}>
                Add to mix
              </button>
              <span className="meta">
                Uses your original recording, untouched.{" "}
                {mixPlaying ? "Starts where the mix is playing." : "Starts at bar 1."}
              </span>
            </div>
          </div>
        ) : (
          <div className="card" key={source.id}>
            <div className="meta">Text note</div>
            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{source.text}</p>
          </div>
        ),
      )}
    </div>
  );
}
