import { useEffect, useState } from "react";
import type { ProjectId } from "../domain/ids";
import type { LyricVersion } from "../domain/lyrics";
import { toText } from "../domain/lyrics";
import { GlassCard } from "./components/GlassCard";
import { Icon } from "./components/Icon";
import { PillButton } from "./components/PillButton";
import type { ProjectRepository } from "./data/repository";
import type { SingStatus } from "./data/singRepository";

import { readComposer, type SingComposerState, saveComposer } from "./state/singComposer";

const options = {
  Genre: ["Melodic dubstep", "Future bass", "Melodic bass", "Indie folk"],
  Mood: ["Hopeful", "Restless", "Bittersweet"],
  Voice: ["Airy alto", "Warm tenor", "Close harmony"],
};

export function SingComposer({
  repo,
  projectId,
  head,
  status,
  onGenerate,
  unconnected,
  onRecordVocal,
  saving,
}: {
  repo: ProjectRepository;
  projectId: ProjectId;
  head: LyricVersion;
  status: SingStatus | null;
  onGenerate: (direction: string) => void;
  unconnected: boolean;
  onRecordVocal: () => void;
  saving: boolean;
}) {
  const [composer, setComposer] = useState(() => readComposer(projectId));
  const { fromVibe, direction: editingDirection, picks, vibe, edited } = composer;
  function change(value: Partial<SingComposerState>) {
    setComposer((current) => ({ ...current, ...value }));
  }
  useEffect(() => saveComposer(projectId, composer), [projectId, composer]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = status?.draft;
  const empty = !toText(head.snapshot).trim();
  const locked = Object.values(head.snapshot.lines).some((line) => line.locked);
  const direction = [...Object.keys(options).map((key) => picks[key]), editingDirection.trim()]
    .filter(Boolean)
    .join(", ");
  const draftText = edited && edited.id === draft?._id ? edited.text : (draft?.text ?? "");
  const showVibe = empty || fromVibe;
  async function perform(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {showVibe && (
        <GlassCard className="sing-vibe">
          <label htmlFor="sing-vibe">Start from a vibe</label>
          <textarea
            id="sing-vibe"
            className="note"
            rows={3}
            value={vibe}
            onChange={(e) => change({ vibe: e.target.value })}
            placeholder="What should this song feel like?"
          />
          <PillButton
            variant="primary"
            disabled={busy || !vibe.trim() || draft?.state === "pending"}
            onClick={() =>
              perform(() =>
                repo.proposeLyrics({
                  projectId,
                  vibe,
                  direction,
                }),
              )
            }
          >
            {draft?.state === "pending" ? "Writing lyrics…" : "Propose lyrics"}
          </PillButton>
          {draft?.state === "failed" && <p role="alert">{draft.error}</p>}
          {draft?.state === "ready" && (
            <>
              <label htmlFor="sing-draft">Draft lyrics</label>
              <textarea
                id="sing-draft"
                className="note"
                rows={9}
                value={draftText}
                onChange={(e) => change({ edited: { id: draft._id, text: e.target.value } })}
              />
              {!empty && (
                <p className="hint">
                  {locked
                    ? "Your sheet contains locked lines. The draft will follow the existing lyrics."
                    : "Accepting makes this your current sheet. The earlier version stays in history."}
                </p>
              )}
              <PillButton
                variant="primary"
                disabled={busy || saving || !draftText.trim()}
                onClick={() =>
                  perform(async () => {
                    await repo.acceptLyrics({
                      projectId,
                      id: draft._id,
                      expectedHead: head.id,
                      text: draftText,
                    });
                    change({
                      fromVibe: false,
                      edited: null,
                      direction: [draft.vibe, editingDirection.trim()].filter(Boolean).join(" · "),
                    });
                  })
                }
              >
                Accept lyrics
              </PillButton>
            </>
          )}
          {!empty && (
            <PillButton onClick={() => change({ fromVibe: false })}>Use current lyrics</PillButton>
          )}
          {error && <p role="alert">{error}</p>}
        </GlassCard>
      )}
      <GlassCard>
        {!empty && (
          <details className="sing-sheet">
            <summary>
              Whole lyric sheet · {head.snapshot.order.length} lines · {head.id.slice(0, 8)}
            </summary>
            <p className="meta">Lyric version {head.id}</p>
            {head.snapshot.order.map((id) => {
              const line = head.snapshot.lines[id];
              return (
                line && (
                  <p key={id}>
                    {line.sectionLabel && <strong>[{line.sectionLabel}] </strong>}
                    {line.text}
                    {line.locked && <span className="meta"> · Locked</span>}
                  </p>
                )
              );
            })}
          </details>
        )}
        {Object.entries(options).map(([group, values]) => (
          <fieldset className="sing-options" key={group}>
            <legend className="meta">{group}</legend>
            <div className="sing-pills">
              {values.map((value) => (
                <PillButton
                  key={value}
                  aria-pressed={picks[group] === value}
                  variant={picks[group] === value ? "primary" : "secondary"}
                  onClick={() =>
                    change({ picks: { ...picks, [group]: picks[group] === value ? "" : value } })
                  }
                >
                  {value}
                </PillButton>
              ))}
            </div>
          </fieldset>
        ))}
        <label className="meta" htmlFor="direction">
          Other direction
        </label>
        <input
          id="direction"
          aria-label="Direction: genre, mood, voice"
          className="text-field"
          placeholder="A quiet verse, then a wide-open chorus"
          value={editingDirection}
          onChange={(e) => change({ direction: e.target.value })}
        />
        {!empty && !showVibe && (
          <div className="sing-pills">
            <PillButton
              variant="primary"
              disabled={status?.remaining === 0}
              onClick={() => onGenerate(direction)}
            >
              Generate a sung demo from these lyrics
            </PillButton>
            <PillButton onClick={() => change({ fromVibe: true })}>Start from a vibe</PillButton>
          </div>
        )}
        {unconnected && (
          <div className="unconnected">
            <p>Song generation isn't connected yet. You can still record your own vocal.</p>
            <PillButton onClick={onRecordVocal}>
              <Icon name="mic" /> Record your own vocal
            </PillButton>
          </div>
        )}
      </GlassCard>
    </>
  );
}
