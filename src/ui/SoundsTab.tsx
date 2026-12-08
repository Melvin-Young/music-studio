import { useState } from "react";
import { BACKINGS, filterBackings } from "../audio/backings/catalog.ts";
import type { BackingId } from "../domain/ids.ts";
import { useTransport } from "./components/Dock.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
import { SoundsCard } from "./SoundsCard.tsx";
import type { WorkspaceStore } from "./state/store.ts";
import type { WorkspaceState } from "./state/workspace.ts";
import "./SoundsTab.css";

const genres = Array.from(
  new Map(BACKINGS.map(({ genre, genreLabel }) => [genre, genreLabel])),
  ([value, label]) => ({ value, label }),
);
const moods = [...new Set(BACKINGS.flatMap((backing) => backing.moods))]
  .sort()
  .map((mood) => ({ value: mood, label: mood }));

function SoundsFilters({
  label,
  choices,
  selected,
  onSelect,
}: {
  label: string;
  choices: readonly { value: string; label: string }[];
  selected: string | null;
  onSelect: (value: string | null) => void;
}) {
  return (
    <fieldset className="sounds-filter">
      <legend>{label}</legend>
      <div className="sounds-chips">
        {choices.map(({ value, label }) => (
          <PillButton
            key={value}
            aria-pressed={selected === value}
            onClick={() => onSelect(selected === value ? null : value)}
          >
            {label}
          </PillButton>
        ))}
      </div>
    </fieldset>
  );
}

export function SoundsTab({ store, state }: { store: WorkspaceStore; state: WorkspaceState }) {
  const [genre, setGenre] = useState<string | null>(null);
  const [mood, setMood] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const playing = useTransport();
  const preview = playing.target?.kind === "audition" ? playing.target : null;
  const backings = filterBackings({ genre, mood, description });
  const selected = BACKINGS.find(({ id }) => id === state.mix.backingId);
  const canUndo = state.soundsBackingUndo !== null;
  const showUndoInHeader = canUndo && !backings.some(({ id }) => id === state.mix.backingId);
  const chooseBacking = (backingId: BackingId) =>
    store.dispatch({ kind: "mix", edit: { kind: "setBacking", backingId } });
  const undo = () => store.dispatch({ kind: "undoBacking" });

  return (
    <div className="panel content-panel sounds-tab">
      <div className="sounds-search">
        <label htmlFor="sounds-description">Describe a sound</label>
        <input
          id="sounds-description"
          type="search"
          autoComplete="off"
          placeholder="Dreamy, soft drums…"
          value={description}
          onChange={(event) => setDescription(event.currentTarget.value)}
        />
      </div>
      <SoundsFilters label="Genre" choices={genres} selected={genre} onSelect={setGenre} />
      <SoundsFilters label="Mood" choices={moods} selected={mood} onSelect={setMood} />
      <p role="status" className="visually-hidden">
        {selected ? `Song backing set to ${selected.title}` : "Song has no backing"}
      </p>
      <SectionHeader title="Backings" detail={backings.length} className="sounds-heading">
        {showUndoInHeader && <PillButton onClick={undo}>Undo backing</PillButton>}
      </SectionHeader>
      {backings.length > 0 ? (
        <div className="sounds-catalog">
          {backings.map((backing) => (
            <SoundsCard
              key={backing.id}
              backing={backing}
              previewBar={
                preview?.backingId === backing.id ? (preview.fromBar ?? backing.hookBar) : null
              }
              loading={playing.loading}
              inUse={state.mix.backingId === backing.id}
              canUndo={canUndo}
              onUse={() => chooseBacking(backing.id)}
              onUndo={undo}
            />
          ))}
        </div>
      ) : (
        <p className="hint">No backings match. Try a different description or clear a filter.</p>
      )}
    </div>
  );
}
