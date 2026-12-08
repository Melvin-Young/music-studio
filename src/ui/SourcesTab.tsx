import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PPQ, type SourceId, sampleFrame, type TakeId, tick } from "../domain/ids";
import { headVersion, toText } from "../domain/lyrics";
import type { FrameRange, SourceRef } from "../domain/sources";
import {
  audioPassages,
  type DraftAction,
  isProductionDirection,
  type Passage,
  type SourceAction,
  sourceActions,
  textPassages,
} from "../domain/sourcesMaterial";
import { bpmOf, playSource, stop, transport } from "./audio/engine";
import { GlassCard } from "./components/GlassCard";
import { Icon } from "./components/Icon";
import { ListRow } from "./components/ListRow";
import { PillButton } from "./components/PillButton";
import { SectionHeader } from "./components/SectionHeader";
import type { ProjectRepository, WorkspaceAudioSource } from "./data/repository";
import type { SourcesJob } from "./data/sourcesRepository";
import { formatClock, type Recorder } from "./recording";
import { SourcesCapture } from "./SourcesCapture";
import { SourcesProposal } from "./SourcesProposal";
import { SourcesWaveform } from "./SourcesWaveform";
import { acceptSourcesDraft } from "./state/sourcesDraft";
import type { WorkspaceStore } from "./state/store";
import type { WorkspaceState } from "./state/workspace";
import "./SourcesTab.css";

export function SourcesTab({
  store,
  state,
  repo,
  recorder,
  shownSourceId,
  shownRange,
  onAddedToMix,
}: {
  store: WorkspaceStore;
  state: WorkspaceState;
  repo: ProjectRepository;
  recorder: Recorder;
  shownSourceId: SourceId | null;
  shownRange?: FrameRange;
  onAddedToMix: (id: TakeId) => void;
}) {
  const [selection, setSelection] = useState<SourceId[]>([]);
  const [jobs, setJobs] = useState<SourcesJob[] | null>(null);
  const [ranges, setRanges] = useState<Record<string, FrameRange>>(() =>
    shownSourceId && shownRange ? { [shownSourceId]: shownRange } : {},
  );
  const [focused, setFocused] = useState<SourceId | null>(shownSourceId);
  const [error, setError] = useState("");
  const [requestedJob, setRequestedJob] = useState<string | null>(null);
  useEffect(() => {
    if (!requestedJob || !jobs?.some((j) => j._id === requestedJob)) return;
    document.getElementById(`proposal-${requestedJob}`)?.focus();
    setRequestedJob(null);
  }, [jobs, requestedJob]);
  const work = repo.sourceWork;
  const playing = useSyncExternalStore(transport.subscribe, transport.getState);
  const snapshot = headVersion(state.history).snapshot;
  const empty = snapshot.order.length === 1 && toText(snapshot) === "";
  const selected = state.selectedLineId;
  const afterLineId =
    selected && !empty && snapshot.order.includes(selected)
      ? selected
      : empty
        ? null
        : (snapshot.order.at(-1) ?? null);
  const rangeFor = (s: WorkspaceAudioSource) =>
    ranges[s.id] ?? { start: sampleFrame(0), end: s.lengthFrames };
  const chooseRange = (s: SourceId, r: FrameRange) => setRanges((old) => ({ ...old, [s]: r }));
  const pending = useRef(new Set<SourceId>());
  useEffect(
    () => work?.subscribe(state.projectId, setJobs, (e) => setError(e.message)),
    [state.projectId, work],
  );
  useEffect(() => {
    if (!work || !jobs) return;
    for (const s of state.sources)
      if (
        s.kind === "audio" &&
        !jobs.some((j) => j.mode === "transcribe" && j.selection[0]?.sourceId === s.id) &&
        !pending.current.has(s.id)
      ) {
        pending.current.add(s.id);
        void work
          .submit({
            projectId: state.projectId,
            mode: "transcribe",
            selection: [{ sourceId: s.id }],
          })
          .catch((e) => {
            pending.current.delete(s.id);
            setError(String(e));
          });
      }
  }, [work, jobs, state.sources, state.projectId]);
  useEffect(() => {
    if (shownSourceId)
      document.getElementById(`source-${shownSourceId}`)?.scrollIntoView({ block: "center" });
  }, [shownSourceId]);
  const attempt = (operation: () => Promise<unknown>) => {
    setError("");
    void operation().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  };
  function submit(mode: SourceAction, refs: SourceRef[]) {
    if (!work) {
      setError("Source suggestions are unavailable on this workspace.");
      return;
    }
    attempt(() =>
      work
        .submit({
          mode,
          projectId: state.projectId,
          base: state.history.headId,
          selection: refs,
        })
        .then(setRequestedJob),
    );
  }
  function insertWords(passages: Passage[]) {
    const lines = passages
      .filter((p) => !isProductionDirection(p.text))
      .map((p) => ({ text: p.text, sourceRefs: [p.ref] }));
    if (!lines.length) return;
    if (store.dispatch({ kind: "edit", command: { kind: "applySourceLines", afterLineId, lines } }))
      return;
    const current = headVersion(store.getState().history).snapshot;
    const last = current.order.filter((id) => !snapshot.lines[id]).at(-1);
    if (last) store.dispatch({ kind: "selectLine", lineId: last });
    store.dispatch({ kind: "navigate", tab: "lyrics" });
  }
  function keep(source: WorkspaceAudioSource, range: FrameRange) {
    const beat =
      playing.target?.kind === "mix"
        ? Math.round((transport.position() * bpmOf(state.mix.backingId) * 4) / 60)
        : 0;
    store.dispatch({
      kind: "mix",
      edit: {
        kind: "addTake",
        sourceId: source.id,
        startTick: tick((beat * PPQ) / 4),
        trimStart: range.start,
        lengthFrames: range.end,
      },
    });
    const take = store.getState().mix.takes.at(-1);
    if (take) onAddedToMix(take.id);
  }
  function show(ref: SourceRef) {
    const s = state.sources.find((s) => s.id === ref.sourceId);
    if (!s) return;
    setFocused(s.id);
    document.getElementById(`source-${s.id}`)?.scrollIntoView({ block: "center" });
    if (s.kind === "audio" && ref.range && "start" in ref.range) {
      chooseRange(s.id, ref.range);
      void playSource(s, ref.range);
    }
  }
  function bring(mode: DraftAction) {
    submit(
      mode,
      selection.map((id) => {
        const s = state.sources.find((s) => s.id === id);
        return s?.kind === "audio" ? { sourceId: id, range: rangeFor(s) } : { sourceId: id };
      }),
    );
  }
  const check = (id: SourceId, label: string) => (
    <label className="sources-check">
      <input
        type="checkbox"
        aria-label={`Select ${label}`}
        checked={selection.includes(id)}
        onChange={(e) =>
          setSelection((list) => (e.target.checked ? [...list, id] : list.filter((x) => x !== id)))
        }
      />
      Select
    </label>
  );
  const proposals = (jobs ?? []).filter((j) => j.mode !== "transcribe").reverse();
  return (
    <div className="panel content-panel sources-panel">
      <SectionHeader title="Capture" />
      <SourcesCapture repo={repo} projectId={state.projectId} recorder={recorder} />
      {error && <p role="alert">{error}</p>}
      <SectionHeader title="Captured" detail={state.sources.length || undefined} />
      {!state.sources.length && (
        <GlassCard>
          <p className="hint">Nothing captured yet. Record a hum or a line.</p>
        </GlassCard>
      )}
      {[...state.sources].reverse().map((s) => {
        const shown = focused === s.id;
        const badge = shown && shownSourceId === s.id && (
          <span className="in-use">From your lyrics</span>
        );
        if (s.kind === "text") {
          const passages = textPassages(s);
          return (
            <GlassCard key={s.id} id={`source-${s.id}`} data-shown={shown} aria-label="Text note">
              <ListRow
                leading={
                  <span className="row-icon">
                    <Icon name="note" />
                  </span>
                }
                title="Text note"
                trailing={check(s.id, s.text.slice(0, 32))}
              />
              {badge}
              <p className="source-note">{s.text}</p>
              <PillButton
                disabled={!passages.some((p) => !isProductionDirection(p.text))}
                onClick={() => insertWords(passages)}
              >
                Use these words
              </PillButton>
            </GlassCard>
          );
        }
        const range = rangeFor(s);
        const transcript = jobs?.find(
          (j) => j.mode === "transcribe" && j.selection[0]?.sourceId === s.id,
        );
        const passages = audioPassages(s, range, transcript?.words ?? []);
        const active = playing.target?.kind === "source" && playing.target.sourceId === s.id;
        return (
          <GlassCard key={s.id} id={`source-${s.id}`} data-shown={shown}>
            <ListRow
              leading={
                <PillButton
                  className="row-icon"
                  aria-label={`${active ? "Stop" : "Play"} ${s.label}`}
                  onClick={() => (active ? stop() : void playSource(s, range))}
                >
                  <Icon name={active ? "stop" : "play"} />
                </PillButton>
              }
              title={s.label}
              subtitle={formatClock(s.lengthFrames / s.sampleRate)}
              trailing={check(s.id, s.label)}
            />
            {badge}
            <SourcesWaveform source={s} range={range} onRange={(r) => chooseRange(s.id, r)} />
            {transcript?.status === "ready" ? (
              <div>
                <span className="meta">Provisional transcript</span>
                <p className="source-note">
                  {passages.map((p) => p.text).join(" ") || "No words in this range."}
                </p>
              </div>
            ) : transcript?.status === "failed" ? (
              <div>
                <p className="meta" role="status">
                  {transcript.error}
                </p>
                <PillButton onClick={() => work && attempt(() => work.retry(transcript._id))}>
                  Retry transcription
                </PillButton>
              </div>
            ) : (
              <p className="meta" role="status">
                {work ? "Transcribing…" : "Transcription unavailable."}
              </p>
            )}
            <div className="row">
              <PillButton
                disabled={!passages.some((p) => !isProductionDirection(p.text))}
                onClick={() => submit("words", [{ sourceId: s.id, range }])}
              >
                Use the words
              </PillButton>
              <PillButton
                disabled={!passages.length}
                onClick={() => submit("direction", [{ sourceId: s.id, range }])}
              >
                Use the production direction
              </PillButton>
              <PillButton
                aria-label="Keep this performance · Add to mix"
                onClick={() => keep(s, range)}
              >
                Keep this performance
              </PillButton>
            </div>
            <p className="meta">Use this musical idea · Not available yet</p>
          </GlassCard>
        );
      })}
      {state.sources.length > 0 && (
        <>
          <SectionHeader title="Bring these together" detail={`${selection.length} selected`} />
          <GlassCard>
            {selection.length < 2 && (
              <p className="hint">Select two or more sources to propose a lyric draft.</p>
            )}
            <div className="row">
              {(Object.keys(sourceActions) as DraftAction[]).map((mode) => (
                <PillButton
                  key={mode}
                  disabled={selection.length < 2 || state.save.kind !== "saved"}
                  onClick={() => bring(mode)}
                >
                  {sourceActions[mode]}
                </PillButton>
              ))}
            </div>
          </GlassCard>
        </>
      )}
      {proposals.length > 0 && <SectionHeader title="Proposals" />}
      {proposals.map((job) => (
        <SourcesProposal
          key={job._id}
          job={job}
          state={state}
          show={show}
          retry={() => work && attempt(() => work.retry(job._id))}
          acceptNote={(index) => work && attempt(() => work.accept(job._id, index))}
          accept={() => {
            if (!job.proposal?.lines.length || !job.base) return;
            const input = {
              base: job.base,
              proposalId: job._id,
              replace: job.mode !== "words",
              afterLineId,
              lines: job.proposal.lines,
            };
            attempt(() => acceptSourcesDraft(store, repo, input));
          }}
        />
      ))}
    </div>
  );
}
