import { useEffect, useState } from "react";
import type { FailureReason } from "../domain/jobs.ts";
import { headVersion, toText } from "../domain/lyrics.ts";
import { Icon } from "./components/Icon.tsx";
import type { ProjectRepository, WorkspaceJob } from "./data/repository.ts";
import type { WorkspaceStore } from "./state/store.ts";
import type { WorkspaceState } from "./state/workspace.ts";

const FAILURE_TEXT: Record<FailureReason, string> = {
  provider_unconfigured: "Song generation isn't connected yet. Your lyrics and mix are unaffected.",
  provider_error: "The singing service had a problem. Your lyrics and mix are unaffected.",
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
    <div className="panel">
      <h2>Sung demo</h2>
      <form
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
            : "The demo sings the current sheet, exactly as it is now."}
        </p>
        {configured === false && (
          <div className="card unconnected">
            <p>Song generation isn't connected yet. You can still record your own vocal.</p>
            <button type="button" className="record-button" onClick={onRecordVocal}>
              <Icon name="mic" /> Record your own vocal
            </button>
          </div>
        )}
        <button type="submit" className="primary" disabled={lyrics === ""}>
          Generate a sung demo from these lyrics
        </button>
      </form>

      <h2>Requests</h2>
      {jobs.length === 0 && <p className="hint">No demos requested yet.</p>}
      {jobs.map((job) => (
        <section
          className="card"
          key={job.id}
          aria-label={`Demo request: ${STATE_TEXT[job.state]}`}
        >
          <div className="row">
            <span className="job-state" data-state={job.state}>
              {STATE_TEXT[job.state]}
            </span>
            <span className="meta">{when(job.createdAt)}</span>
          </div>
          <div className="meta">{versionLabel(job)}</div>
          {job.direction !== "" && <div className="meta">Direction: {job.direction}</div>}
          {job.state === "failed" && <p>{FAILURE_TEXT[job.failure.reason]}</p>}
          {job.state === "succeeded" &&
            (job.resultUrl ? (
              // biome-ignore lint/a11y/useMediaCaption: generated singing has no caption track; the lyrics are on the sheet.
              <audio controls src={job.resultUrl} aria-label="Sung demo" />
            ) : (
              <p className="hint">The audio for this demo is no longer stored.</p>
            ))}
          {(job.state === "queued" || job.state === "running") && (
            <button
              type="button"
              onClick={() =>
                store.dispatch({ kind: "write", write: { kind: "cancelJob", jobId: job.id } })
              }
            >
              Cancel
            </button>
          )}
        </section>
      ))}
    </div>
  );
}
