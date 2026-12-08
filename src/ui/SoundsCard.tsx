import { type CSSProperties, useState } from "react";
import type { CatalogBacking } from "../audio/backings/catalog.ts";
import { barSeconds } from "../audio/backings/render.ts";
import { audition, stop } from "./audio/engine.ts";
import { GlassCard } from "./components/GlassCard.tsx";
import { Icon } from "./components/Icon.tsx";
import { ListRow } from "./components/ListRow.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { Slider } from "./components/Slider.tsx";
import { formatClock } from "./recording.ts";

export function SoundsCard({
  backing,
  previewBar,
  loading,
  inUse,
  canUndo,
  onUse,
  onUndo,
}: {
  backing: CatalogBacking;
  previewBar: number | null;
  loading: boolean;
  inUse: boolean;
  canUndo: boolean;
  onUse: () => void;
  onUndo: () => void;
}) {
  const [lastBar, setLastBar] = useState(backing.hookBar);
  const { title, sections } = backing;
  const auditioning = previewBar !== null;
  const markerIndex = Math.max(
    0,
    sections.findIndex(({ startBar }) => startBar === (previewBar ?? lastBar)),
  );
  const marker = sections[markerIndex];
  const hookLabel = sections.find(({ startBar }) => startBar === backing.hookBar)?.label ?? "hook";
  const metadata = [
    `${backing.bpm} BPM`,
    backing.key,
    formatClock(Math.round(backing.durationSeconds)),
  ]
    .filter(Boolean)
    .join(" · ");

  const play = () => {
    if (auditioning) {
      stop();
      return;
    }
    setLastBar(backing.hookBar);
    void audition(backing.id);
  };

  const seek = (index: number) => {
    const section = sections[index];
    if (!section) return;
    setLastBar(section.startBar);
    void audition(backing.id, section.startBar === backing.hookBar ? undefined : section.startBar);
  };

  return (
    <GlassCard className="sounds-card" aria-label={title} data-in-use={inUse}>
      <ListRow
        action={{
          "aria-label": `Audition ${title} from the ${hookLabel}`,
          "aria-pressed": auditioning,
          onClick: play,
        }}
        leading={
          <span className="sounds-cover" data-art={backing.art} aria-hidden="true">
            <span>
              <Icon name={auditioning ? "stop" : "play"} />
            </span>
          </span>
        }
        title={title}
        subtitle={
          <>
            <span>{backing.genreLabel}</span>
            <span>{metadata}</span>
          </>
        }
        trailing={inUse && <span className="in-use">In use</span>}
      />
      {marker && (
        <div
          className="sounds-timeline"
          style={{ "--sounds-markers": sections.length } as CSSProperties}
        >
          <div className="sounds-preview-label">
            <span>
              {auditioning ? (loading ? "Preparing…" : "Playing excerpt") : "Section preview"}
            </span>
            <span>{formatClock(marker.startBar * barSeconds(backing))}</span>
          </div>
          {sections.length > 1 && (
            <>
              <Slider
                min={0}
                max={sections.length - 1}
                step={1}
                value={markerIndex}
                aria-label={`Seek ${title} by section`}
                aria-valuetext={`${marker.label}, bar ${marker.startBar + 1}`}
                onChange={(event) => seek(event.currentTarget.valueAsNumber)}
              />
              <div className="sounds-markers" aria-hidden="true">
                {sections.map(({ label, startBar }, index) => (
                  <span key={startBar} data-current={index === markerIndex}>
                    {label}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className="sounds-card-actions">
        <span className="meta">{backing.source}</span>
        {(!inUse || canUndo) && (
          <PillButton
            variant={inUse ? "secondary" : "primary"}
            aria-label={inUse ? "Undo backing" : `Use backing: ${title}`}
            onClick={inUse ? onUndo : onUse}
          >
            {inUse ? "Undo" : "Use backing"}
          </PillButton>
        )}
      </div>
    </GlassCard>
  );
}
