import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PPQ, type SourceId, type TakeId, tick } from "../domain/ids.ts";
import { headVersion, toText } from "../domain/lyrics.ts";
import type { TextSource } from "../domain/sources.ts";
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
  shownSourceId,
  onAddedToMix,
}: {
  store: WorkspaceStore;
  state: WorkspaceState;
  recorder: Recorder;
  /** The source a lyric line's "Show source" pointed at, highlighted until Sources is left. */
  shownSourceId: SourceId | null;
  onAddedToMix: (takeId: TakeId) => void;
}) {
  const [note, setNote] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const playing = useSyncExternalStore(transport.subscribe, transport.getState);
  const sources = [...state.sources].reverse();
  const recording = recorder.status.kind === "recording";
  const mixPlaying = playing.target?.kind === "mix";
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (shownSourceId === null) return;
    panelRef.current?.querySelector('[data-shown="true"]')?.scrollIntoView({ block: "center" });
  }, [shownSourceId]);

  const snapshot = headVersion(state.history).snapshot;
  const selected = state.selectedLineId;
  const blankSheet = snapshot.order.length === 1 && toText(snapshot) === "";
  const afterSelected = selected !== null && !blankSheet && snapshot.order.includes(selected);
  // A new song's lone blank line stays below the note's words, ready for the next line.
  const afterLineId = afterSelected
    ? selected
    : blankSheet
      ? null
      : (snapshot.order.at(-1) ?? null);
  const placement = afterSelected ? " after the selected line" : blankSheet ? "" : " at the end";

  const insertWords = (source: TextSource) => {
    const error = store.dispatch({
      kind: "edit",
      command: { kind: "insertLines", afterLineId, text: source.text, sourceId: source.id },
    });
    if (error) return;
    const before = new Set(snapshot.order);
    const inserted = headVersion(store.getState().history).snapshot.order.filter(
      (id) => !before.has(id),
    );
    const last = inserted.at(-1);
    if (last) store.dispatch({ kind: "selectLine", lineId: last });
    store.dispatch({ kind: "navigate", tab: "lyrics" });
  };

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
    <div className="panel" ref={panelRef}>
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
      {sources.map((source) => {
        const shown = source.id === shownSourceId;
        const shownBadge = shown && <span className="in-use">From your lyrics</span>;
        return source.kind === "audio" ? (
          <div className="card" key={source.id} data-shown={shown}>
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
              {shownBadge}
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
          <section className="card" key={source.id} aria-label="Text note" data-shown={shown}>
            <div className="row">
              <span className="meta" style={{ flex: 1 }}>
                Text note
              </span>
              {shownBadge}
            </div>
            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{source.text}</p>
            <div className="add-to-mix">
              <button type="button" onClick={() => insertWords(source)}>
                Use these words
              </button>
              <span className="meta">
                Adds them to your lyrics{placement}, linked back to this note.
              </span>
            </div>
          </section>
        );
      })}
    </div>
  );
}
