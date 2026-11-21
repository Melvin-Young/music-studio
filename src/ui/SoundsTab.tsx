import { BACKINGS } from "../audio/backings/catalog.ts";
import type { Genre } from "../audio/backings/spec.ts";
import { audition, stop } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { useTransport } from "./Dock.tsx";
import type { WorkspaceStore } from "./state/store.ts";
import type { WorkspaceState } from "./state/workspace.ts";

const GENRE_LABEL: Record<Genre, string> = {
  "melodic-dubstep": "Melodic dubstep",
  trap: "Trap",
  "lofi-hip-hop": "Lo-fi hip hop",
  "house-pop": "House pop",
  "acoustic-ballad": "Acoustic ballad",
};

const GENRES = Object.keys(GENRE_LABEL) as Genre[];

export function SoundsTab({ store, state }: { store: WorkspaceStore; state: WorkspaceState }) {
  const playing = useTransport();
  return (
    <div className="panel">
      <p className="hint">
        Tap a backing to hear it from the hook. Every backing here is made for this app and yours to
        use.
      </p>
      {GENRES.map((genre) => {
        const backings = BACKINGS.filter((b) => b.genre === genre);
        if (backings.length === 0) return null;
        return (
          <section key={genre} aria-label={GENRE_LABEL[genre]}>
            <h2>{GENRE_LABEL[genre]}</h2>
            {backings.map((backing) => {
              const inUse = state.mix.backingId === backing.id;
              const auditioning =
                playing.target?.kind === "audition" && playing.target.backingId === backing.id;
              return (
                <div className="card backing-card" key={backing.id} data-in-use={inUse}>
                  <button
                    type="button"
                    className="audition"
                    aria-label={`Audition ${backing.title}, ${backing.bpm} bpm`}
                    aria-pressed={auditioning}
                    onClick={() => (auditioning ? stop() : void audition(backing.id))}
                  >
                    <Icon name={auditioning ? "stop" : "play"} />
                    <span>
                      <span className="card-title">{backing.title}</span>
                      <br />
                      <span className="meta">
                        {backing.bpm} bpm · {GENRE_LABEL[backing.genre]}
                        {auditioning && playing.loading ? " · preparing…" : ""}
                      </span>
                    </span>
                  </button>
                  {inUse ? (
                    <span className="in-use">In use</span>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Use this backing: ${backing.title}`}
                      onClick={() =>
                        store.dispatch({
                          kind: "mix",
                          edit: { kind: "setBacking", backingId: backing.id },
                        })
                      }
                    >
                      Use this backing
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
