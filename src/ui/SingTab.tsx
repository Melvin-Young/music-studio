import { useEffect, useRef, useState } from "react";
import type { FailureReason } from "../domain/jobs.ts";
import { headVersion, toText } from "../domain/lyrics.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import type { SingStatus } from "./data/singRepository";
import { formatClock } from "./recording";
import { SingComposer } from "./SingComposer";
import { playSungTake } from "./singPlayback";
import "./SingTab.css";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
import type { ProjectRepository, WorkspaceJob } from "./data/repository.ts";
import type { WorkspaceStore } from "./state/store.ts";
import type { WorkspaceState } from "./state/workspace.ts";

const FAILURE_TEXT: Record<FailureReason, string> = {
  provider_unconfigured: "Song generation isn't connected yet. Your lyrics and mix are unaffected.",
  provider_error: "The singing service had a problem. Your lyrics and mix are unaffected.",
  spending_limit: "This deployment has reached its 300-song spending limit.",
  timeout: "The singing service took too long, so the request was stopped.",
  lyric_mismatch_rejected: "The sung words didn't match your lyrics, so the result was set aside.",
};

const STATE_TEXT: Record<WorkspaceJob["state"], string> = {
  queued: "Queued",
  running: "Generating",
  succeeded: "Ready",
  failed: "Didn't finish",
  cancelled: "Cancelled",
};

const when = (time: number) =>
  new Date(time).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function SingTab({
  store,
  state,
  repo,
  onRecordVocal,
}: {
  store: WorkspaceStore;
  state: WorkspaceState;
  repo: ProjectRepository;
  onRecordVocal: () => void;
}) {
  const [status, setStatus] = useState<SingStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [now, setNow] = useState(Date.now);
  const active = state.jobs.some((job) => job.state === "queued" || job.state === "running");
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(
    () =>
      repo.watchSing(
        state.projectId,
        (value) => {
          setStatus(value);
          setStatusError("");
        },
        (error) => setStatusError(error.message),
      ),
    [repo, state.projectId],
  );
  // Unknown until the backend answers; only a definite "not connected" earns the notice.
  const [configured, setConfigured] = useState<boolean | null>(null);
  const head = headVersion(state.history);
  const jobs = [...state.jobs].reverse();
  const requested = useRef(false);
  const latestCard = useRef<HTMLElement>(null);
  const latestId = jobs[0]?.id;
  useEffect(() => {
    if (latestId && requested.current) {
      requested.current = false;
      latestCard.current?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
  }, [latestId]);

  function submit(lyricVersionId: WorkspaceJob["lyricVersionId"], direction: string) {
    if (store.getState().outbox.some((w) => w.kind === "submitJob")) return;
    requested.current = true;
    store.dispatch({ kind: "write", write: { kind: "submitJob", lyricVersionId, direction } });
  }

  useEffect(() => {
    let live = true;
    repo.providerStatus().then(
      (status) => live && setConfigured(status.configured),
      () => live && setConfigured(null),
    );
    return () => {
      live = false;
    };
  }, [repo]);

  const versionLabel = (job: WorkspaceJob) => {
    const version = state.history.versions[job.lyricVersionId];
    if (job.lyricVersionId === head.id) return "Current lyrics";
    if (!version) return "An earlier version of the lyrics";
    const firstLine = toText(version.snapshot)
      .split("\n")
      .find((l) => l.trim() !== "");
    return `Lyrics from ${when(version.createdAt)}${firstLine ? `: “${firstLine}”` : ""}`;
  };

  return (
    <div className="panel content-panel">
      <SectionHeader title="Sung demo" />
      <SingComposer
        head={head}
        status={status}
        projectId={state.projectId}
        repo={repo}
        saving={state.save.kind !== "saved"}
        unconnected={configured === false}
        onRecordVocal={onRecordVocal}
        onGenerate={(direction) => submit(head.id, direction)}
      />
      {statusError && <p role="alert">{statusError}</p>}
      <SectionHeader
        title="Takes"
        detail={status ? `${status.remaining} renders left` : undefined}
      />
      {jobs.length === 0 && (
        <GlassCard>
          <p className="hint">No demos requested yet.</p>
        </GlassCard>
      )}
      {jobs.map((job) => (
        <GlassCard
          ref={job.id === latestId ? latestCard : undefined}
          key={job.id}
          aria-label={`Demo request: ${STATE_TEXT[job.state]}`}
        >
          <ListRow
            title={status?.currentJobId === job.id ? "Current song" : STATE_TEXT[job.state]}
            subtitle={when(job.createdAt)}
          />
          {(job.state === "running" || job.state === "queued") && (
            <p role="status">
              {job.state === "queued" ? "Waiting to render" : "Rendering the whole song"} ·{" "}
              {formatClock((now - job.createdAt) / 1000)}
            </p>
          )}
          {job.renderedAt !== undefined && job.firstCaptureAt !== undefined && (
            <p>
              {job.savedAt === undefined ? "Ready in" : "Made in"}{" "}
              {formatClock(((job.savedAt ?? job.renderedAt) - job.firstCaptureAt) / 1000)}
            </p>
          )}
          <div className="meta">{versionLabel(job)}</div>
          {job.direction !== "" && <div className="meta">Direction: {job.direction}</div>}
          {job.state === "failed" && (
            <p role="status">
              {FAILURE_TEXT[job.failure.reason]} {job.failure.detail}
            </p>
          )}
          {job.state === "succeeded" &&
            (job.resultUrl ? (
              <>
                {/* biome-ignore lint/a11y/useMediaCaption: the adjacent take transcript and words provide a text alternative. */}
                <audio controls src={job.resultUrl} aria-label="Sung demo" />
                <PillButton
                  onClick={() => {
                    void playSungTake(state, job);
                    store.dispatch({ kind: "navigate", tab: "lyrics" });
                  }}
                  disabled={!state.history.versions[job.lyricVersionId]}
                >
                  Play over lyrics
                </PillButton>
              </>
            ) : (
              <p className="hint">The audio for this demo is no longer stored.</p>
            ))}
          {job.state === "succeeded" && job.take && (
            <>
              {job.take.status === "rejected" && <p role="status">Take: rejected</p>}
              {job.take.match.status === "unavailable" ? (
                <p role="status">Lyric check unavailable. {job.take.match.detail}</p>
              ) : (
                job.take.status !== "accepted" && (
                  <p className="hint">Compare the transcript with what you hear.</p>
                )
              )}
              {job.take.match.lockedMismatch && (
                <p>Locked words differ from the transcript. Listen and review before accepting.</p>
              )}
              {job.take.match.status === "checked" && (
                <p>
                  Matched: {job.take.match.words.filter((word) => word.kind === "matched").length}
                  {", "}
                  missing: {job.take.match.words.filter((word) => word.kind === "missing").length}
                  {", "}
                  changed: {job.take.match.words.filter((word) => word.kind === "changed").length}
                  {", "}
                  words outside accepted lyrics:{" "}
                  {(job.take.match.unexpected ?? job.take.match.extra).length}.
                </p>
              )}
              {(job.take.match.repeatedLines?.length ?? 0) > 0 && (
                <p>Repeated lines: {job.take.match.repeatedLines?.length}. Repeats are allowed.</p>
              )}
              <details>
                <summary>Word comparison and transcript</summary>
                <ul>
                  {job.take.match.words.map((word) => (
                    <li key={`${word.lineId}-${word.position}`}>
                      {word.expected}: {word.kind}
                      {word.heard && word.kind === "changed" ? ` → ${word.heard}` : ""}
                      {word.locked ? " (locked)" : ""}
                    </li>
                  ))}
                </ul>
                {job.take.match.extra.length > 0 && (
                  <p>Additional words, including repeats: {job.take.match.extra.join(" ")}</p>
                )}
                {(job.take.match.repeatedLines?.length ?? 0) > 0 && (
                  <p>Repeated lines: {job.take.match.repeatedLines?.join(" / ")}</p>
                )}
                <p>
                  Transcript:{" "}
                  {job.take.match.transcript.map((word) => word.text).join(" ") || "Unavailable"}
                </p>
              </details>
              <div className="row">
                <PillButton
                  variant="primary"
                  disabled={status?.currentJobId === job.id || !job.resultUrl}
                  onClick={() =>
                    store.dispatch({
                      kind: "write",
                      write: { kind: "reviewJob", jobId: job.id, decision: "accepted" },
                    })
                  }
                >
                  Accept take
                </PillButton>
                <PillButton
                  variant="destructive"
                  disabled={job.take.status === "rejected"}
                  onClick={() =>
                    store.dispatch({
                      kind: "write",
                      write: { kind: "reviewJob", jobId: job.id, decision: "rejected" },
                    })
                  }
                >
                  Reject take
                </PillButton>
              </div>
            </>
          )}
          {(job.state === "succeeded" || job.state === "failed") && (
            <PillButton
              disabled={status?.remaining === 0}
              onClick={() => submit(job.lyricVersionId, job.direction)}
            >
              Regenerate whole song{status ? ` · ${status.remaining} left` : ""}
            </PillButton>
          )}
          {(job.state === "queued" || job.state === "running") && (
            <PillButton
              variant="destructive"
              onClick={() =>
                store.dispatch({ kind: "write", write: { kind: "cancelJob", jobId: job.id } })
              }
            >
              Cancel
            </PillButton>
          )}
        </GlassCard>
      ))}
    </div>
  );
}
