import { useState } from "react";
import { BACKINGS } from "../audio/backings/catalog.ts";
import type { PcmBuffer } from "../audio/pcm.ts";
import { type Db, db, PPQ, type Tick } from "../domain/ids.ts";
import type { Take } from "../domain/mix.ts";
import type { MixdownStage } from "../workers/protocol.ts";
import { exportMix } from "./audio/audioWorker.ts";
import { loadSource, playMix, stop } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { useTransport } from "./Dock.tsx";
import { formatClock } from "./recording.ts";
import type { WorkspaceStore } from "./state/store.ts";
import type { MixEdit, WorkspaceState } from "./state/workspace.ts";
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
  | { kind: "done"; bytes: number; seconds: number }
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

export function MixTab({ store, state }: { store: WorkspaceStore; state: WorkspaceState }) {
  const { mix } = state;
  const playing = useTransport();
  const [exporting, setExporting] = useState<ExportState>({ kind: "idle" });
  const backing = BACKINGS.find((b) => b.id === mix.backingId);
  const beatsPerBar = backing?.meter[0] ?? 4;
  const sources = audioSources(state);
  const edit = (change: MixEdit) => store.dispatch({ kind: "mix", edit: change });
  const empty = mix.backingId === null && mix.takes.length === 0;
  const mixPlaying = playing.target?.kind === "mix";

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
      download(result.bytes, `${state.title.trim() || "Untitled song"}.wav`);
      setExporting({ kind: "done", bytes: result.bytes.byteLength, seconds: result.seconds });
    } catch (error) {
      setExporting({ kind: "failed", message: String(error) });
    }
  };

  return (
    <div className="panel">
      <div className="row">
        {mixPlaying ? (
          <button type="button" onClick={stop}>
            <Icon name="stop" /> <span>Stop mix</span>
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={empty}
            onClick={() => void playMix(mix, sources)}
          >
            <span className="row">
              <Icon name="play" /> Play mix
            </span>
          </button>
        )}
      </div>
      {empty && (
        <p className="hint">
          Choose a backing in Sounds and keep a performance from Sources to build a mix.
        </p>
      )}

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
        <p className="hint">No backing yet.</p>
      )}

      <h2>Takes</h2>
      {mix.takes.length === 0 && <p className="hint">No takes yet.</p>}
      {mix.takes.map((take, index) => {
        const source = sources.find((s) => s.id === take.sourceId);
        const name = source?.label ?? `Take ${index + 1}`;
        const nudge = (deltaTicks: number) =>
          edit({ kind: "nudgeTake", takeId: take.id, deltaTicks });
        return (
          <section className="card" key={take.id} aria-label={`Take: ${name}`}>
            <div className="row">
              <span className="card-title" style={{ flex: 1 }}>
                {name}
              </span>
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
      <button
        type="button"
        disabled={empty || exporting.kind === "running"}
        onClick={() => void runExport()}
      >
        Export WAV
      </button>
      <p className="hint" role="status">
        {exporting.kind === "running" && STAGE_TEXT[exporting.stage]}
        {exporting.kind === "done" &&
          `Exported ${formatClock(exporting.seconds)} of audio, ${formatBytes(exporting.bytes)}.`}
        {exporting.kind === "failed" && `Export failed: ${exporting.message}`}
      </p>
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
