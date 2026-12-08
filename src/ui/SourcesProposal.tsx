import { headVersion, withLockedLines } from "../domain/lyrics";
import { describeSourceRef, type SourceRef } from "../domain/sources";
import { sourceActions } from "../domain/sourcesMaterial";
import { GlassCard } from "./components/GlassCard";
import { PillButton } from "./components/PillButton";
import type { SourcesJob } from "./data/sourcesRepository";
import type { WorkspaceState } from "./state/workspace";

export function SourcesProposal({
  job,
  state,
  accept,
  acceptNote,
  retry,
  show,
}: {
  job: SourcesJob;
  state: WorkspaceState;
  accept: () => void;
  acceptNote: (index: number) => void;
  retry: () => void;
  show: (ref: SourceRef) => void;
}) {
  if (job.mode === "transcribe") return null;
  const title =
    job.mode === "direction"
      ? "Production direction"
      : job.mode === "words"
        ? "Words from the recording"
        : sourceActions[job.mode];
  const current = headVersion(state.history);
  const existing =
    current.id !== job.base &&
    Object.values(state.history.versions).some(
      (v) => v.reason.kind === "insert-suggestion" && v.reason.suggestionKind === job._id,
    );
  const base = job.base && state.history.versions[job.base];
  const proposed = job.proposal?.lines ?? [];
  const ordered =
    job.mode === "words" || !base ? proposed : withLockedLines(base.snapshot, proposed);
  const links = (refs: SourceRef[]) =>
    refs.map((ref) => {
      const s = state.sources.find((s) => s.id === ref.sourceId);
      return (
        s && (
          <button
            className="sources-link meta"
            key={JSON.stringify(ref)}
            type="button"
            onClick={() => show(ref)}
          >
            {describeSourceRef(ref, s)}
          </button>
        )
      );
    });
  return (
    <GlassCard id={`proposal-${job._id}`} tabIndex={-1} aria-label={title}>
      <strong>{title}</strong>
      {job.status === "failed" ? (
        <>
          <p role="alert">{job.error}</p>
          <PillButton onClick={retry}>Retry {title.toLowerCase()}</PillButton>
        </>
      ) : !job.proposal ? (
        <p role="status">Preparing a proposal…</p>
      ) : (
        <>
          {job.mode !== "direction" && (
            <>
              <span className="meta">
                {existing
                  ? "Accepted"
                  : job.mode === "words"
                    ? "Proposed lyric lines"
                    : "Proposed draft"}
              </span>
              <ol className="sources-proposal">
                {ordered.map((line) =>
                  "locked" in line ? (
                    <li key={line.id}>
                      {line.text}
                      <span className="meta">Locked · kept verbatim</span>
                      {links(line.sourceRefs)}
                    </li>
                  ) : (
                    <li key={line.id ?? JSON.stringify(line)}>
                      <span>{line.text}</span>
                      <span className="meta">
                        {line.origin === "invented"
                          ? "Newly written"
                          : line.origin === "quoted"
                            ? "Quoted"
                            : "Rearranged"}
                      </span>
                      {links(line.sourceRefs)}
                    </li>
                  ),
                )}
              </ol>
              {!job.proposal.lines.length && <p>No lyric lines proposed.</p>}
              {!existing &&
                job.proposal.lines.length > 0 &&
                (current.id === job.base ? (
                  <PillButton variant="primary" onClick={accept}>
                    {job.mode === "words"
                      ? "Add these words to lyrics"
                      : "Accept as new lyric version"}
                  </PillButton>
                ) : (
                  <p className="meta">
                    Lyrics have changed. Bring these sources together again for the current version.
                  </p>
                ))}
            </>
          )}
          {job.proposal.observations.map((obs, i) => (
            <div key={obs.id ?? JSON.stringify(obs)}>
              <span className="meta">
                {obs.category} · {job.accepted?.includes(i) ? "Accepted" : "Proposed"}
              </span>
              <p>{obs.text}</p>
              {links(obs.sourceRefs)}
              {!job.accepted?.includes(i) && (
                <PillButton onClick={() => acceptNote(i)}>Accept production note</PillButton>
              )}
            </div>
          ))}
          {job.mode === "direction" && !job.proposal.observations.length && (
            <p>No production direction found in these words.</p>
          )}
        </>
      )}
    </GlassCard>
  );
}
