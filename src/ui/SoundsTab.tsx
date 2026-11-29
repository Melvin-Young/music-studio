import { BACKINGS } from "../audio/backings/catalog.ts";
import type { Genre } from "../audio/backings/spec.ts";
import { audition, stop } from "./audio/engine.ts";
import { useTransport } from "./components/Dock.tsx";
import { GlassCard } from "./components/GlassCard.tsx";
import { Icon } from "./components/Icon.tsx";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { SectionHeader } from "./components/SectionHeader.tsx";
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
    <div className="panel content-panel">
      <p className="hint">
        Tap a backing to hear it from the hook. Every backing here is made for this app and yours to
        use.
      </p>
      {GENRES.map((genre) => {
        const backings = BACKINGS.filter((b) => b.genre === genre);
        if (backings.length === 0) return null;
        return (
          <section key={genre} aria-label={GENRE_LABEL[genre]}>
            <SectionHeader title={GENRE_LABEL[genre]} />
            {backings.map((backing) => {
              const inUse = state.mix.backingId === backing.id;
              const auditioning =
                playing.target?.kind === "audition" && playing.target.backingId === backing.id;
              return (
                <GlassCard key={backing.id} data-in-use={inUse}>
                  <ListRow
                    action={{
                      "aria-label": `Audition ${backing.title}, ${backing.bpm} bpm`,
                      "aria-pressed": auditioning,
                      onClick: () => (auditioning ? stop() : void audition(backing.id)),
                    }}
                    leading={
                      <span className="row-icon backing-art" aria-hidden="true">
                        <Icon name={auditioning ? "stop" : "play"} />
                      </span>
                    }
                    title={backing.title}
                    subtitle={`${backing.bpm} bpm${auditioning && playing.loading ? " · preparing…" : ""}`}
                    trailing={
                      inUse ? (
                        <span className="in-use">In use</span>
                      ) : (
                        <PillButton
                          aria-label={`Use backing: ${backing.title}`}
                          onClick={() =>
                            store.dispatch({
                              kind: "mix",
                              edit: { kind: "setBacking", backingId: backing.id },
                            })
                          }
                        >
                          Use backing
                        </PillButton>
                      )
                    }
                  />
                </GlassCard>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
