import { useEffect, useRef } from "react";
import { BACKINGS } from "../audio/backings/catalog.ts";
import { type Db, db, PPQ, sampleFrame, type TakeId, type Tick } from "../domain/ids.ts";
import { playMix, resetTransport, stop } from "./audio/engine.ts";
import { useTransport } from "./components/Dock.tsx";
import { GlassCard } from "./components/GlassCard.tsx";
import { Icon } from "./components/Icon.tsx";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
import { Slider } from "./components/Slider.tsx";
import { MixExport } from "./MixExport.tsx";
import { MixPunch } from "./MixPunch.tsx";
import { MixSong } from "./MixSongs.tsx";
import { MixTimeline } from "./MixTimeline.tsx";
import { formatClock, type Recorder } from "./recording.ts";
import type { RenderedJob } from "./state/MixArrangement.ts";
import type { WorkspaceStore } from "./state/store.ts";
import { audioSources, type MixEdit, type Tab, type WorkspaceState } from "./state/workspace.ts";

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
export function MixTab({
  store,
  state,
  addedTakeId,
  recorder,
  onNavigate,
}: {
  recorder: Recorder;
  store: WorkspaceStore;
  state: WorkspaceState;
  /** The take just added from Sources, highlighted so the author sees where it landed. */
  addedTakeId: TakeId | null;
  onNavigate: (tab: Tab) => void;
}) {
  const { mix } = state;
  const stored = store.getState().mix;
  const fullSong = !!stored.activeSong;
  const songJobs = state.jobs.filter((j): j is RenderedJob => j.state === "succeeded");
  const playing = useTransport();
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

  const chooseBacking = (
    <PillButton onClick={() => onNavigate("sounds")}>Choose a backing</PillButton>
  );
  const addRecording = (
    <PillButton onClick={() => onNavigate("sources")}>Add a recording</PillButton>
  );

  const songs = songJobs
    .filter((j) => j.id !== stored.activeSong)
    .map((job) => <MixSong key={job.id} job={job} lane={stored.songLanes?.[job.id]} edit={edit} />);
  if (empty) {
    return (
      <div className="panel content-panel">
        <SectionHeader title="Start a mix" />
        <GlassCard>
          <p>
            A mix starts with either a backing track or one of your recordings. Add the other
            whenever you like.
          </p>
          <div className="row">
            {chooseBacking}
            {addRecording}
          </div>
        </GlassCard>
        {songs.length > 0 && <SectionHeader title="Full songs" />}
        {songs}
      </div>
    );
  }

  return (
    <div className="panel content-panel">
      <SectionHeader title={fullSong ? "Full song" : "Arrangement"} />
      <MixTimeline
        state={state}
        backing={backing}
        sources={sources}
        edit={edit}
        fullSong={fullSong}
      />
      <div className="row">
        {mixPlaying ? (
          <PillButton variant="primary" onClick={stop}>
            <Icon name="stop" /> <span>Stop mix</span>
          </PillButton>
        ) : (
          <PillButton variant="primary" onClick={() => void playMix(mix, sources)}>
            <Icon name="play" /> Play mix
          </PillButton>
        )}
        {fullSong ? (
          <PillButton
            onClick={() => {
              resetTransport();
              edit({ kind: "selectPerformance" });
            }}
          >
            Back to performance
          </PillButton>
        ) : (
          backing && <MixPunch state={state} recorder={recorder} beats={beatsPerBar} />
        )}
      </div>
      {recorder.status.kind === "idle" && recorder.status.error && (
        <p role="alert">{recorder.status.error}</p>
      )}
      {!fullSong && <SectionHeader title="Backing" />}
      {backing ? (
        <GlassCard>
          <ListRow
            leading={
              <span className="row-icon backing-art" aria-hidden="true">
                <Icon name="music" />
              </span>
            }
            title={backing.title}
            subtitle={`${backing.bpm} bpm · ${backing.bars} bars`}
          />
          <LevelSlider
            label={`${backing.title} level`}
            value={mix.backingGainDb}
            onChange={(gainDb) => edit({ kind: "setBackingGain", gainDb })}
          />
        </GlassCard>
      ) : (
        !fullSong && (
          <GlassCard>
            <p className="hint">No backing yet; the mix plays your recordings alone.</p>
            {chooseBacking}
          </GlassCard>
        )
      )}

      <SectionHeader title={fullSong ? "Song controls" : "Takes"} />
      {mix.takes.length === 0 && (
        <GlassCard>
          <p className="hint">No recordings in the mix yet.</p>
          {addRecording}
        </GlassCard>
      )}
      {mix.takes.map((take, index) => {
        const source = sources.find((s) => s.id === take.sourceId);
        const name = source?.label ?? `Take ${index + 1}`;
        const justAdded = take.id === addedTakeId;
        const nudge = (deltaTicks: number) =>
          edit({ kind: "nudgeTake", takeId: take.id, deltaTicks });
        return (
          <GlassCard
            key={take.id}
            aria-label={`Take: ${name}`}
            data-just-added={justAdded}
            ref={justAdded ? addedRef : undefined}
          >
            <ListRow
              title={name}
              subtitle={justAdded && <span className="in-use">Just added</span>}
              trailing={
                <span className="position" aria-live="polite">
                  <span className="visually-hidden">Starts at bar.beat </span>
                  {formatPosition(take.startTick, beatsPerBar)}
                </span>
              }
            />
            <fieldset className="nudge-row">
              <legend className="visually-hidden">Move {name}</legend>
              <PillButton onClick={() => nudge(-PPQ)}>−1 beat</PillButton>
              <PillButton onClick={() => nudge(-SIXTEENTH)}>−1/16</PillButton>
              <PillButton onClick={() => nudge(SIXTEENTH)}>+1/16</PillButton>
              <PillButton onClick={() => nudge(PPQ)}>+1 beat</PillButton>
            </fieldset>
            <LevelSlider
              label={`${name} level`}
              value={take.gainDb}
              onChange={(gainDb) => edit({ kind: "setTakeGain", takeId: take.id, gainDb })}
            />
            <div className="row">
              <PillButton
                aria-pressed={take.muted}
                onClick={() => edit({ kind: "setTakeMuted", takeId: take.id, muted: !take.muted })}
              >
                {take.muted ? "Muted" : "Mute"}
              </PillButton>
              <PillButton
                aria-pressed={!!take.solo}
                onClick={() =>
                  edit({
                    kind: "region",
                    takeId: take.id,
                    change: { kind: "setSolo", solo: !take.solo },
                  })
                }
              >
                Solo
              </PillButton>
              {!fullSong && (
                <PillButton
                  aria-pressed={!!take.vocalChain}
                  onClick={() =>
                    edit({
                      kind: "region",
                      takeId: take.id,
                      change: { kind: "setChain", enabled: !take.vocalChain },
                    })
                  }
                >
                  Vocal chain {take.vocalChain ? "on" : "off"}
                </PillButton>
              )}
              {!fullSong && (
                <PillButton
                  variant="destructive"
                  onClick={() => edit({ kind: "removeTake", takeId: take.id })}
                >
                  Remove take
                </PillButton>
              )}
              {source && (
                <span className="meta">
                  {formatClock((take.trimEnd - take.trimStart) / source.sampleRate)} long
                </span>
              )}
            </div>
            {take.vocalChain && (
              <span className="meta">Low-cut EQ, gentle compression and room reverb applied.</span>
            )}
            {source && (
              <details className="mix-trims">
                <summary>Trim recording</summary>
                <label className="level">
                  Start{" "}
                  <Slider
                    aria-label={`${name} trim start`}
                    min={0}
                    max={take.trimEnd - 1}
                    step={1}
                    value={take.trimStart}
                    aria-valuetext={`${(take.trimStart / source.sampleRate).toFixed(2)} seconds`}
                    onChange={(e) =>
                      edit({
                        kind: "region",
                        takeId: take.id,
                        change: {
                          kind: "setTrim",
                          trimStart: sampleFrame(+e.target.value),
                          trimEnd: take.trimEnd,
                        },
                      })
                    }
                  />
                  <output>{(take.trimStart / source.sampleRate).toFixed(2)} s</output>
                </label>
                <label className="level">
                  End{" "}
                  <Slider
                    aria-label={`${name} trim end`}
                    min={take.trimStart + 1}
                    max={source.lengthFrames}
                    step={1}
                    value={take.trimEnd}
                    aria-valuetext={`${(take.trimEnd / source.sampleRate).toFixed(2)} seconds`}
                    onChange={(e) =>
                      edit({
                        kind: "region",
                        takeId: take.id,
                        change: {
                          kind: "setTrim",
                          trimStart: take.trimStart,
                          trimEnd: sampleFrame(+e.target.value),
                        },
                      })
                    }
                  />
                  <output>{(take.trimEnd / source.sampleRate).toFixed(2)} s</output>
                </label>
              </details>
            )}
          </GlassCard>
        );
      })}

      {songs.length > 0 && <SectionHeader title="Full songs" />}
      {songs}
      <MixExport
        key={JSON.stringify([
          state.title,
          mix.backingId,
          mix.backingGainDb,
          mix.takes,
          mix.limiter,
        ])}
        mix={mix}
        sources={sources}
        title={state.title}
      />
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
      <Slider
        min={MIN_DB}
        max={MAX_DB}
        step={1}
        value={value}
        aria-valuetext={formatDb(value)}
        onChange={(e) => onChange(db(Number(e.currentTarget.value)))}
      />
      <output>{formatDb(value)}</output>
    </label>
  );
}
