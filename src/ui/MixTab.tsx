import { useEffect, useRef, useState } from "react";
import { BACKINGS } from "../audio/backings/catalog.ts";
import type { PcmBuffer } from "../audio/pcm.ts";
import { type Db, db, PPQ, type TakeId, type Tick } from "../domain/ids.ts";
import type { Take } from "../domain/mix.ts";
import type { MixdownStage } from "../workers/protocol.ts";
import { exportMix } from "./audio/audioWorker.ts";
import { loadSource, playMix, stop } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { useTransport } from "./Dock.tsx";
import { formatClock } from "./recording.ts";
import type { WorkspaceStore } from "./state/store.ts";
import type { MixEdit, Tab, WorkspaceState } from "./state/workspace.ts";
import { audioSources } from "./Workspace.tsx";

const SIXTEENTH = PPQ / 4;
const MIN_DB = -36;
const MAX_DB = 6;

/** `bar.beat`, plus `.n` for the 16th when the take sits between beats; bars and beats count from 1. */
export function formatPosition(position: Tick, beatsPerBar: number): string {
  const beatIndex = Math.floor(position / PPQ);
  const bar = Math.floor(beatIndex / beatsPerBar) + 1;
  const beat = (beatIndex % beatsPerBar) + 1;
  const sixteenth = Math.floor((position % PPQ) / SIXTEENTH);
  return sixteenth === 0 ? `${bar}.${beat}` : `${bar}.${beat}.${sixteenth + 1}`;
}

const formatDb = (value: Db) => `${value > 0 ? "+" : ""}${value} dB`;
const formatBytes = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.round(bytes / 1000)} kB`;

type ExportState =
  | { kind: "idle" }
  | { kind: "running"; stage: MixdownStage | "loading takes" }
  | { kind: "done"; bytes: Uint8Array; fileName: string; seconds: number }
  | { kind: "failed"; message: string };

const STAGE_TEXT: Record<MixdownStage | "loading takes", string> = {
  "loading takes": "Loading recordings…",
  "rendering backing": "Rendering the backing…",
  mixing: "Mixing…",
  encoding: "Writing the WAV…",
};

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/wav" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function MixTab({
  store,
  state,
  addedTakeId,
  onNavigate,
}: {
  store: WorkspaceStore;
  state: WorkspaceState;
  /** The take just added from Sources, highlighted so the author sees where it landed. */
  addedTakeId: TakeId | null;
  onNavigate: (tab: Tab) => void;
}) {
  const { mix } = state;
  const playing = useTransport();
  const [exporting, setExporting] = useState<ExportState>({ kind: "idle" });
  const addedRef = useRef<HTMLElement>(null);
  const backing = BACKINGS.find((b) => b.id === mix.backingId);
  const beatsPerBar = backing?.meter[0] ?? 4;
  const sources = audioSources(state);
  const edit = (change: MixEdit) => store.dispatch({ kind: "mix", edit: change });
  const empty = mix.backingId === null && mix.takes.length === 0;
  const mixPlaying = playing.target?.kind === "mix";

  useEffect(() => {
    if (addedTakeId !== null) addedRef.current?.scrollIntoView({ block: "nearest" });
  }, [addedTakeId]);

  const runExport = async () => {
    setExporting({ kind: "running", stage: "loading takes" });
    try {
      const byId = new Map(sources.map((s) => [s.id, s]));
      const takes: { take: Take; pcm: PcmBuffer }[] = [];
      for (const take of mix.takes) {
        const source = byId.get(take.sourceId);
        if (source) takes.push({ take, pcm: await loadSource(source) });
      }
      const result = await exportMix(mix, takes, (stage) =>
        setExporting({ kind: "running", stage }),
      );
      const fileName = `${state.title.trim() || "Untitled song"}.wav`;
      download(result.bytes, fileName);
      setExporting({ kind: "done", bytes: result.bytes, fileName, seconds: result.seconds });
    } catch (error) {
      setExporting({ kind: "failed", message: String(error) });
    }
  };

  const chooseBacking = (
    <button type="button" onClick={() => onNavigate("sounds")}>
      Choose a backing
    </button>
  );
  const addRecording = (
    <button type="button" onClick={() => onNavigate("sources")}>
      Add a recording
    </button>
  );

  if (empty) {
    return (
      <div className="panel">
        <h2>Start a mix</h2>
        <div className="card empty-mix">
          <p>
            A mix starts with either a backing track or one of your recordings. Add the other
            whenever you like.
          </p>
          <div className="row">
            {chooseBacking}
            {addRecording}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="row">
        {mixPlaying ? (
          <button type="button" onClick={stop}>
            <Icon name="stop" /> <span>Stop mix</span>
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => void playMix(mix, sources)}>
            <span className="row">
              <Icon name="play" /> Play mix
            </span>
          </button>
        )}
      </div>

      <h2>Backing</h2>
      {backing ? (
        <div className="card">
          <div className="card-title">{backing.title}</div>
          <div className="meta">
            {backing.bpm} bpm · {backing.bars} bars
          </div>
          <LevelSlider
            label={`${backing.title} level`}
            value={mix.backingGainDb}
            onChange={(gainDb) => edit({ kind: "setBackingGain", gainDb })}
          />
        </div>
      ) : (
        <div className="row">
          <p className="hint">No backing yet; the mix plays your recordings alone.</p>
          {chooseBacking}
        </div>
      )}

      <h2>Takes</h2>
      {mix.takes.length === 0 && (
        <div className="row">
          <p className="hint">No recordings in the mix yet.</p>
          {addRecording}
        </div>
      )}
      {mix.takes.map((take, index) => {
        const source = sources.find((s) => s.id === take.sourceId);
        const name = source?.label ?? `Take ${index + 1}`;
        const justAdded = take.id === addedTakeId;
        const nudge = (deltaTicks: number) =>
          edit({ kind: "nudgeTake", takeId: take.id, deltaTicks });
        return (
          <section
            className="card"
            key={take.id}
            aria-label={`Take: ${name}`}
            data-just-added={justAdded}
            ref={justAdded ? addedRef : undefined}
          >
            <div className="row">
              <span className="card-title" style={{ flex: 1 }}>
                {name}
              </span>
              {justAdded && <span className="in-use">Just added</span>}
              <span className="position" aria-live="polite">
                <span className="visually-hidden">Starts at bar.beat </span>
                {formatPosition(take.startTick, beatsPerBar)}
              </span>
            </div>
            <fieldset className="row" style={{ border: "none", padding: 0, margin: 0 }}>
              <legend className="visually-hidden">Move {name}</legend>
              <button type="button" onClick={() => nudge(-PPQ)}>
                −1 beat
              </button>
              <button type="button" onClick={() => nudge(-SIXTEENTH)}>
                −1/16
              </button>
              <button type="button" onClick={() => nudge(SIXTEENTH)}>
                +1/16
              </button>
              <button type="button" onClick={() => nudge(PPQ)}>
                +1 beat
              </button>
            </fieldset>
            <LevelSlider
              label={`${name} level`}
              value={take.gainDb}
              onChange={(gainDb) => edit({ kind: "setTakeGain", takeId: take.id, gainDb })}
            />
            <div className="row">
              <button
                type="button"
                aria-pressed={take.muted}
                onClick={() => edit({ kind: "setTakeMuted", takeId: take.id, muted: !take.muted })}
              >
                {take.muted ? "Muted" : "Mute"}
              </button>
              <button type="button" onClick={() => edit({ kind: "removeTake", takeId: take.id })}>
                Remove take
              </button>
              {source && (
                <span className="meta">
                  {formatClock((take.trimEnd - take.trimStart) / source.sampleRate)} long
                </span>
              )}
            </div>
          </section>
        );
      })}

      <h2>Export</h2>
      <div className="export-status" role="status" data-kind={exporting.kind}>
        {exporting.kind === "idle" && "Exports the whole mix as a WAV file to your downloads."}
        {exporting.kind === "running" && STAGE_TEXT[exporting.stage]}
        {exporting.kind === "done" &&
          `${exporting.fileName} ready · ${formatClock(exporting.seconds)} · ${formatBytes(exporting.bytes.byteLength)} · download started`}
        {exporting.kind === "failed" && `Export failed: ${exporting.message}`}
      </div>
      <div className="row">
        <button
          type="button"
          disabled={exporting.kind === "running"}
          onClick={() => void runExport()}
        >
          Export WAV
        </button>
        {exporting.kind === "done" && (
          <button type="button" onClick={() => download(exporting.bytes, exporting.fileName)}>
            Download again
          </button>
        )}
      </div>
    </div>
  );
}

function LevelSlider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Db;
  onChange: (value: Db) => void;
}) {
  return (
    <label className="level">
      <span className="visually-hidden">{label}</span>
      <input
        type="range"
        min={MIN_DB}
        max={MAX_DB}
        step={1}
        value={value}
        onChange={(e) => onChange(db(Number(e.currentTarget.value)))}
      />
      <output>{formatDb(value)}</output>
    </label>
  );
}
