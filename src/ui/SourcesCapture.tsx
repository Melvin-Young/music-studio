import { useRef, useState, useSyncExternalStore } from "react";
import type { ProjectId } from "../domain/ids";
import { GlassCard } from "./components/GlassCard";
import { Icon } from "./components/Icon";
import { PillButton } from "./components/PillButton";
import type { ProjectRepository } from "./data/repository";
import { newId } from "./newId";
import { formatClock, type Recorder, recordingInput } from "./recording";

type ImportItem = { id: string; file: File; error?: string };
const imports = new Map<ProjectId, ImportItem[]>();
const empty: ImportItem[] = [];
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
function update(project: ProjectId, edit: (jobs: ImportItem[]) => ImportItem[]) {
  imports.set(project, edit(imports.get(project) ?? []));
  for (const listener of listeners) listener();
}
async function importFile(repo: ProjectRepository, projectId: ProjectId, file: File) {
  update(projectId, (jobs) => [...jobs.filter((j) => j.file !== file), { file, id: newId() }]);
  try {
    const input = await recordingInput(file, file.name);
    await repo.addAudioSource({ projectId, ...input });
    update(projectId, (jobs) => jobs.filter((j) => j.file !== file));
  } catch (error) {
    update(projectId, (jobs) =>
      jobs.map((j) =>
        j.file === file
          ? { ...j, error: error instanceof Error ? error.message : "Could not import audio." }
          : j,
      ),
    );
  }
}

export function SourcesCapture({
  repo,
  projectId,
  recorder,
}: {
  repo: ProjectRepository;
  projectId: ProjectId;
  recorder: Recorder;
}) {
  const draftKey = `sources-note:${projectId}`;
  const [note, setNote] = useState(() => {
    try {
      return localStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });
  const currentNote = useRef(note);
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const queue = useSyncExternalStore(subscribe, () => imports.get(projectId) ?? empty);
  const recording = recorder.status.kind === "recording";
  const saveNote = async () => {
    if (!note.trim() || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await repo.addTextSource({ projectId, text: note });
      if (currentNote.current === note) {
        try {
          if (localStorage.getItem(draftKey) === note) localStorage.removeItem(draftKey);
        } catch {
          /* The source is already saved to the song. */
        }
        currentNote.current = "";
        setNote("");
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the note.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return (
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
            multiple
            type="file"
            accept="audio/*"
            aria-label="Import audio file"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              e.currentTarget.value = "";
              for (const file of files) void importFile(repo, projectId, file);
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
        <p role="alert">{recorder.status.error}</p>
      )}
      {queue.map((item) => (
        <div key={item.id} className="meta" role="status">
          {item.error ? (
            <>
              {item.file.name} · {item.error}{" "}
              <PillButton onClick={() => void importFile(repo, projectId, item.file)}>
                Retry import
              </PillButton>
            </>
          ) : (
            `Importing ${item.file.name}…`
          )}
        </div>
      ))}
      <form
        className="sources-note-form"
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
            void saveNote();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void saveNote();
        }}
      >
        <textarea
          className="note"
          value={note}
          aria-label="Text note"
          placeholder="A phrase, an image, a title idea…"
          rows={2}
          onChange={(e) => {
            const text = e.currentTarget.value;
            currentNote.current = text;
            setNote(text);
            try {
              localStorage.setItem(draftKey, text);
            } catch {
              setError(
                "This device could not save the unfinished note. Add it to the song to keep it.",
              );
            }
          }}
        />
        <div className="row">
          <PillButton type="submit" disabled={saving || !note.trim()}>
            Add text note
          </PillButton>
          {note && !error && <span className="meta">Draft saved on this device</span>}
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
    </GlassCard>
  );
}
