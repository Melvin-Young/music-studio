import { useEffect, useState } from "react";
import { waveformPeaks } from "../audio/sourcesWaveform";
import { sampleFrame } from "../domain/ids";
import type { FrameRange } from "../domain/sources";
import { loadSource } from "./audio/engine";
import { Slider } from "./components/Slider";
import type { WorkspaceAudioSource } from "./data/repository";

export function rangeTime(frames: number, rate: number) {
  const tenths = Math.round((frames / rate) * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}
export function SourcesWaveform({
  source,
  range,
  onRange,
}: {
  source: WorkspaceAudioSource;
  range: FrameRange;
  onRange: (r: FrameRange) => void;
}) {
  const [legacyPeaks, setPeaks] = useState<number[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (source.peaks) return;
    let active = true;
    void loadSource(source)
      .then((pcm) => {
        if (!active) return;
        setPeaks(waveformPeaks(pcm));
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [source]);
  const peaks = source.peaks ?? legacyPeaks;
  const label = (v: number) => rangeTime(v, source.sampleRate);
  return (
    <div className="sources-range">
      <div className="sources-wave">
        <div className="sources-bars" aria-hidden="true">
          {peaks.map((height, i) => (
            <span
              key={i.toString()}
              data-selected={
                (i + 0.5) / peaks.length >= range.start / source.lengthFrames &&
                (i + 0.5) / peaks.length <= range.end / source.lengthFrames
              }
              style={{ height: `${Math.max(4, height * 100)}%` }}
            />
          ))}
        </div>
        {(["start", "end"] as const).map((edge) => (
          <Slider
            key={edge}
            className={`sources-handle sources-${edge}`}
            aria-label={`Range ${edge} for ${source.label}`}
            aria-valuetext={label(range[edge])}
            min={0}
            max={source.lengthFrames}
            step={1}
            value={range[edge]}
            onChange={(e) => {
              const value = Number(e.currentTarget.value);
              onRange({
                ...range,
                [edge]: sampleFrame(
                  edge === "start"
                    ? Math.min(value, range.end - 1)
                    : Math.max(value, range.start + 1),
                ),
              });
            }}
            onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              const delta =
                Math.max(1, Math.round(source.sampleRate / 10)) *
                (e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1);
              onRange({
                ...range,
                [edge]: sampleFrame(
                  edge === "start"
                    ? Math.max(0, Math.min(range.end - 1, range.start + delta))
                    : Math.min(source.lengthFrames, Math.max(range.start + 1, range.end + delta)),
                ),
              });
            }}
          />
        ))}
      </div>
      <div className="sources-times meta">
        <span>{label(range.start)}</span>
        <span>{error ? "Waveform unavailable" : "Selected range"}</span>
        <span>{label(range.end)}</span>
      </div>
    </div>
  );
}
