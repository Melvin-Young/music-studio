import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { BackingSpec } from "../audio/backings/spec.ts";
import { PPQ, secondsToTicks, ticksToSeconds } from "../domain/ids.ts";
import { SIXTEENTH, snapTick } from "../domain/MixArrangement.ts";
import type { Take } from "../domain/mix.ts";
import { bpmOf, cueMix, playMix, transport } from "./audio/engine.ts";
import { usePlayhead, useTransport } from "./components/Dock.tsx";
import { GlassCard } from "./components/GlassCard.tsx";
import { PillButton } from "./components/PillButton.tsx";
import { Slider } from "./components/Slider.tsx";
import type { WorkspaceAudioSource } from "./data/repository.ts";
import { MixWave, useWaveAudio } from "./MixWaveform.tsx";
import type { MixEdit, WorkspaceState } from "./state/workspace.ts";
import "./MixTimeline.css";

export function MixTimeline({
  state,
  backing,
  sources,
  edit,
  fullSong,
}: {
  state: WorkspaceState;
  backing?: BackingSpec;
  sources: WorkspaceAudioSource[];
  edit: (edit: MixEdit) => void;
  fullSong: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const bpm = bpmOf(state.mix.backingId);
  const beats = backing?.meter[0] ?? 4;
  const barSeconds = (beats * 60) / bpm;
  const barWidth = 88 * 2 ** zoom;
  const pixelsPerTick = barWidth / (beats * PPQ);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const duration = state.mix.takes.reduce(
    (max, t) => {
      const source = byId.get(t.sourceId);
      return Math.max(
        max,
        ticksToSeconds(t.startTick, bpm) +
          (source ? (t.trimEnd - t.trimStart) / source.sampleRate : 0),
      );
    },
    (backing?.bars ?? 0) * barSeconds,
  );
  const bars = Math.max(4, Math.ceil(duration / barSeconds) + 1);
  const active = useTransport();
  const seek = (value: number) => {
    const seconds = ticksToSeconds(snapTick(value), bpm);
    if (active.target?.kind === "mix") void playMix(state.mix, sources, seconds);
    else cueMix(seconds, Math.max(duration, seconds));
  };
  const wave = useWaveAudio(undefined, backing?.id);
  return (
    <GlassCard className="mix-arrangement" aria-label="Arrangement timeline">
      <div className="mix-tools">
        <span>
          {bpm} BPM{backing ? "" : " grid"} <span aria-hidden="true">·</span> {beats}/4
        </span>
        <div>
          <span>Zoom</span>
          <PillButton aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
            −
          </PillButton>
          <PillButton aria-label="Zoom in" disabled={zoom === 3} onClick={() => setZoom(zoom + 1)}>
            +
          </PillButton>
        </div>
      </div>
      <div className="mix-scroll">
        <div
          className="mix-grid"
          style={
            {
              width: bars * barWidth,
              "--mix-step": `${pixelsPerTick * SIXTEENTH}px`,
              "--mix-bar": `${barWidth}px`,
            } as CSSProperties
          }
        >
          <div className="mix-ruler">
            {Array.from({ length: bars }, (_, i) => i + 1).map((bar) => (
              <span key={bar} style={{ left: (bar - 1) * barWidth }}>
                {bar}
              </span>
            ))}
            <Slider
              aria-label="Timeline playhead"
              min={0}
              max={bars * beats * PPQ}
              step={SIXTEENTH}
              value={Math.min(bars * beats * PPQ, secondsToTicks(transport.position(), bpm))}
              onChange={(e) => seek(Number(e.target.value))}
            />
          </div>
          {backing && (
            <>
              <div className="mix-sections">
                {backing.sections.map((s) => (
                  <span key={s.startBar} style={{ left: s.startBar * barWidth }}>
                    {s.label}
                  </span>
                ))}
              </div>
              <div className="mix-lane">
                <div className="mix-lane-title">
                  Backing <b>{backing.title}</b>
                </div>
                <div
                  className="mix-strip"
                  data-type="backing"
                  style={{ width: backing.bars * barWidth }}
                >
                  <MixWave
                    pcm={wave?.pcm}
                    error={wave?.error}
                    columns={Math.min(4096, backing.bars * 88)}
                  />
                </div>
              </div>
            </>
          )}
          {state.mix.takes.map((t) => (
            <MixTakeLane
              key={t.id}
              take={t}
              source={byId.get(t.sourceId)}
              fullSong={fullSong}
              pixelsPerTick={pixelsPerTick}
              bpm={bpm}
              maxTick={bars * beats * PPQ}
              edit={edit}
            />
          ))}
          <Cursor bpm={bpm} scale={pixelsPerTick} />
        </div>
      </div>
      <span className="meta">Tap the ruler to cue. Drag takes in 1/16 steps.</span>
    </GlassCard>
  );
}

function Cursor({ bpm, scale }: { bpm: number; scale: number }) {
  const active = useTransport();
  const position = usePlayhead(active.target?.kind === "mix" && !active.loading);
  const marker = useRef<HTMLSpanElement>(null);
  const x = (position * bpm * PPQ * scale) / 60;
  const previous = useRef(x);
  useEffect(() => {
    const viewport = marker.current?.closest<HTMLElement>(".mix-scroll");
    if (
      viewport &&
      active.target?.kind === "mix" &&
      !viewport.querySelector('[data-dragging="true"]')
    ) {
      const edge = viewport.scrollLeft + viewport.clientWidth;
      if (previous.current < edge && x >= edge) viewport.scrollLeft = x - 16;
    }
    previous.current = x;
  }, [x, active.target]);
  return (
    <span
      aria-hidden="true"
      ref={marker}
      className="mix-cursor"
      style={{ transform: `translateX(${x}px)` }}
    />
  );
}

function MixTakeLane({
  take,
  source,
  fullSong,
  pixelsPerTick,
  bpm,
  maxTick,
  edit,
}: {
  take: Take;
  source?: WorkspaceAudioSource;
  fullSong: boolean;
  pixelsPerTick: number;
  bpm: number;
  maxTick: number;
  edit: (e: MixEdit) => void;
}) {
  const audio = useWaveAudio(source);
  const [preview, setPreview] = useState<number | null>(null);
  const drag = useRef<{
    x: number;
    pointer: number;
    scroll: number;
    start: number;
    viewport: HTMLElement;
    frame: number;
  } | null>(null);
  const settling = useRef<Animation | null>(null);
  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
      settling.current?.cancel();
    },
    [],
  );
  const name = source?.label ?? "Recording";
  const durationTicks =
    (((take.trimEnd - take.trimStart) / (source?.sampleRate ?? 48000)) * bpm * PPQ) / 60;
  const offset = () => {
    const d = drag.current;
    if (!d) return take.startTick;
    return Math.max(
      0,
      Math.min(
        maxTick,
        d.start + (d.pointer - d.x + d.viewport.scrollLeft - d.scroll) / pixelsPerTick,
      ),
    );
  };
  const clearDrag = () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    setPreview(null);
  };
  return (
    <div className="mix-lane">
      <div className="mix-lane-title">
        {fullSong ? "Full song" : "Vocal"} <b>{name}</b>
      </div>
      <PillButton
        className="mix-strip"
        data-type={fullSong ? "song" : "vocal"}
        aria-label={`Move ${name}`}
        data-muted={take.muted}
        data-dragging={preview !== null}
        aria-description="Drag or use the left and right arrows to move by a sixteenth note."
        style={{
          marginLeft: (preview ?? take.startTick) * pixelsPerTick,
          width: Math.max(3, durationTicks * pixelsPerTick),
        }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          const button = e.currentTarget;
          const viewport = button.closest<HTMLElement>(".mix-scroll");
          if (!viewport) return;
          const translation = settling.current
            ? new DOMMatrixReadOnly(
                getComputedStyle(button).transform === "none"
                  ? undefined
                  : getComputedStyle(button).transform,
              ).m41
            : 0;
          settling.current?.cancel();
          settling.current = null;
          const start = take.startTick + translation / pixelsPerTick;
          button.setPointerCapture(e.pointerId);
          const d = {
            x: e.clientX,
            pointer: e.clientX,
            scroll: viewport.scrollLeft,
            start,
            viewport,
            frame: 0,
          };
          drag.current = d;
          setPreview(start);
          const followEdge = () => {
            if (drag.current !== d) return;
            const bounds = viewport.getBoundingClientRect();
            const margin = 24;
            const over =
              d.pointer < bounds.left + margin
                ? d.pointer - bounds.left - margin
                : Math.max(0, d.pointer - bounds.right + margin);
            if (over && Math.abs(d.pointer - d.x) > 4) {
              viewport.scrollLeft += Math.max(-12, Math.min(12, over / 2));
              setPreview(offset());
            }
            d.frame = requestAnimationFrame(followEdge);
          };
          d.frame = requestAnimationFrame(followEdge);
        }}
        onPointerMove={(e) => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          drag.current.pointer = e.clientX;
          setPreview(offset());
        }}
        onPointerCancel={clearDrag}
        onPointerUp={(e) => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          drag.current.pointer = e.clientX;
          const release = offset();
          const startTick = snapTick(release);
          clearDrag();
          const dx = (release - startTick) * pixelsPerTick;
          if (Math.abs(dx) > 0.1 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
            // Critically damped snap. A new grab starts at its current presentation offset.
            const frames = Array.from({ length: 19 }, (_, i) => {
              const t = (i / 18) * 8;
              return { transform: `translateX(${i === 18 ? 0 : dx * (1 + t) * Math.exp(-t)}px)` };
            });
            const animation = e.currentTarget.animate(frames, { duration: 200 });
            settling.current = animation;
            animation.onfinish = () => {
              if (settling.current === animation) settling.current = null;
            };
          }
          if (startTick !== take.startTick)
            edit({ kind: "region", takeId: take.id, change: { kind: "moveRegion", startTick } });
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            edit({
              kind: "nudgeTake",
              takeId: take.id,
              deltaTicks: (e.key === "ArrowLeft" ? -1 : 1) * SIXTEENTH,
            });
          }
        }}
      >
        <MixWave
          pcm={audio?.pcm}
          error={audio?.error}
          start={take.trimStart}
          end={take.trimEnd}
          columns={Math.min(2048, Math.max(80, Math.ceil(durationTicks * pixelsPerTick)))}
        />
      </PillButton>
    </div>
  );
}
