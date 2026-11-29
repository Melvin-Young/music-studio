import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PPQ, type SourceId, type TakeId, tick } from "../domain/ids.ts";
import { headVersion, toText } from "../domain/lyrics.ts";
import type { TextSource } from "../domain/sources.ts";
import { bpmOf, playSource, stop, transport } from "./audio/engine.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import { Icon } from "./components/Icon.tsx";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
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
    <div className="panel content-panel" ref={panelRef}>
      <SectionHeader title="Capture" />
      <GlassCard>
        <div className="row">
          <PillButton
            variant="primary"
            aria-pressed={recording}
            disabled={recorder.status.kind === "starting" || recorder.status.kind === "saving"}
            onClick={recording ? recorder.stop : recorder.start}
          >
            <Icon name={recording ? "stop" : "mic"} />
            {recording ? "Stop recording" : "Record"}
          </PillButton>
          <label className="file-button pill-button">
            <Icon name="upload" />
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
          className="card-form"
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
          <PillButton type="submit" disabled={note.trim() === ""}>
            Add text note
          </PillButton>
        </form>
      </GlassCard>

      <SectionHeader title="Captured" />
      {sources.length === 0 && (
        <GlassCard>
          <p className="hint">Nothing captured yet. Record a hum or a line.</p>
        </GlassCard>
      )}
      {sources.map((source) => {
        const shown = source.id === shownSourceId;
        const shownBadge = shown && <span className="in-use">From your lyrics</span>;
        return source.kind === "audio" ? (
          <GlassCard key={source.id} data-shown={shown}>
            <ListRow
              leading={
                playing.target?.kind === "source" && playing.target.sourceId === source.id ? (
                  <PillButton className="row-icon" onClick={stop}>
                    <Icon name="stop" />
                    <span className="visually-hidden">Stop {source.label}</span>
                  </PillButton>
                ) : (
                  <PillButton className="row-icon" onClick={() => void playSource(source)}>
                    <Icon name="play" />
                    <span className="visually-hidden">Play {source.label}</span>
                  </PillButton>
                )
              }
              title={source.label}
              subtitle={
                <>
                  {formatClock(source.lengthFrames / source.sampleRate)} ·{" "}
                  {new Date(source.createdAt).toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </>
              }
              trailing={shownBadge}
            />
            <div className="add-to-mix">
              <PillButton onClick={() => addToMix(source)}>Add to mix</PillButton>
              <span className="meta">
                Uses your original recording, untouched.{" "}
                {mixPlaying ? "Starts where the mix is playing." : "Starts at bar 1."}
              </span>
            </div>
          </GlassCard>
        ) : (
          <GlassCard key={source.id} aria-label="Text note" data-shown={shown}>
            <ListRow
              leading={
                <span className="row-icon" aria-hidden="true">
                  <Icon name="note" />
                </span>
              }
              title="Text note"
              trailing={shownBadge}
            />
            <p className="source-note">{source.text}</p>
            <div className="add-to-mix">
              <PillButton onClick={() => insertWords(source)}>Use these words</PillButton>
              <span className="meta">
                Adds them to your lyrics{placement}, linked back to this note.
              </span>
            </div>
          </GlassCard>
        );
      })}
    </div>
  );
}
