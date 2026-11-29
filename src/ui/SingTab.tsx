import { useEffect, useState } from "react";
import type { FailureReason } from "../domain/jobs.ts";
import { headVersion, toText } from "../domain/lyrics.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import { Icon } from "./components/Icon.tsx";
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
  const [direction, setDirection] = useState("");
  // Unknown until the backend answers; only a definite "not connected" earns the notice.
  const [configured, setConfigured] = useState<boolean | null>(null);
  const head = headVersion(state.history);
  const lyrics = toText(head.snapshot).trim();
  const jobs = [...state.jobs].reverse();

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
      <GlassCard>
        <form
          className="card-form"
          onSubmit={(e) => {
            e.preventDefault();
            store.dispatch({
              kind: "write",
              write: { kind: "submitJob", lyricVersionId: head.id, direction: direction.trim() },
            });
          }}
        >
          <label className="meta" htmlFor="direction">
            Direction: genre, mood, voice
          </label>
          <input
            id="direction"
            className="text-field"
            placeholder="e.g. warm acoustic, hopeful, soft female vocal"
            value={direction}
            onChange={(e) => setDirection(e.currentTarget.value)}
          />
          <p className="hint">
            {lyrics === ""
              ? "Write some lyrics first; the demo sings the current sheet."
              : "The demo uses this saved lyric version. Review the sung words before accepting."}
          </p>
          {configured === false && (
            <div className="unconnected">
              <p>Song generation isn't connected yet. You can still record your own vocal.</p>
              <PillButton onClick={onRecordVocal}>
                <Icon name="mic" /> Record your own vocal
              </PillButton>
            </div>
          )}
          <PillButton type="submit" variant="primary" disabled={lyrics === ""}>
            Generate a sung demo from these lyrics
          </PillButton>
        </form>
      </GlassCard>

      <SectionHeader title="Requests" />
      {jobs.length === 0 && (
        <GlassCard>
          <p className="hint">No demos requested yet.</p>
        </GlassCard>
      )}
      {jobs.map((job) => (
        <GlassCard key={job.id} aria-label={`Demo request: ${STATE_TEXT[job.state]}`}>
          <ListRow title={STATE_TEXT[job.state]} subtitle={when(job.createdAt)} />
          <div className="meta">{versionLabel(job)}</div>
          {job.direction !== "" && <div className="meta">Direction: {job.direction}</div>}
          {job.state === "failed" && (
            <p role="status">
              {FAILURE_TEXT[job.failure.reason]} {job.failure.detail}
            </p>
          )}
          {job.state === "succeeded" &&
            (job.resultUrl ? (
              // biome-ignore lint/a11y/useMediaCaption: generated singing has no caption track; the lyrics are on the sheet.
              <audio controls src={job.resultUrl} aria-label="Sung demo" />
            ) : (
              <p className="hint">The audio for this demo is no longer stored.</p>
            ))}
          {job.state === "succeeded" && job.take && (
            <>
              <p role="status">Take: {job.take.status.replaceAll("_", " ")}</p>
              <p>{job.take.match.detail}</p>
              {job.take.match.lockedMismatch && (
                <p>Locked words differ from the transcript. Listen and review before accepting.</p>
              )}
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
              {(job.take.match.repeatedLines?.length ?? 0) > 0 && (
                <p>
                  Repeated accepted lines: {job.take.match.repeatedLines?.length}. Repeats are
                  informational and do not require review.
                </p>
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
                  disabled={job.take.status === "accepted"}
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
              onClick={() =>
                store.dispatch({
                  kind: "write",
                  write: {
                    kind: "submitJob",
                    lyricVersionId: job.lyricVersionId,
                    direction: job.direction,
                  },
                })
              }
            >
              Regenerate whole song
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
