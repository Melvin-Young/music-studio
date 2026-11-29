import { useEffect, useMemo, useState } from "react";
import { frameCount, type PcmBuffer } from "../audio/pcm.ts";
import type { BackingId } from "../domain/ids.ts";
import { renderBacking } from "./audio/audioWorker.ts";
import { loadSource } from "./audio/engine.ts";
import type { WorkspaceAudioSource } from "./data/repository.ts";

export type WaveSource = Pick<WorkspaceAudioSource, "url" | "label" | "mimeType" | "storageId">;

export function useWaveAudio(source?: WaveSource, backingId?: BackingId) {
  const { url, label, mimeType, storageId } = source ?? {};
  const [audio, setAudio] = useState<{ key: string; pcm?: PcmBuffer; error?: string }>();
  const key = backingId ?? storageId ?? "";
  useEffect(() => {
    let live = true;
    const promise = backingId
      ? renderBacking(backingId)
      : storageId && label !== undefined && mimeType && url !== undefined
        ? loadSource({ storageId, label, mimeType, url })
        : null;
    promise?.then(
      (pcm) => {
        if (live) setAudio({ key, pcm });
      },
      (error) => {
        if (live) setAudio({ key, error: String(error) });
      },
    );
    return () => {
      live = false;
    };
  }, [key, backingId, storageId, label, mimeType, url]);
  return audio?.key === key ? audio : undefined;
}

/** Peak envelope across every channel, including transients on the edge of a bucket. */
export function waveformPath(pcm: PcmBuffer, start: number, end: number, columns: number) {
  const last = Math.min(frameCount(pcm), end);
  const bins = Math.min(columns, Math.max(0, last - start));
  const peaks: number[] = [];
  for (let i = 0; i < bins; i++) {
    const a = start + Math.floor((i * (last - start)) / bins);
    const b = start + Math.floor(((i + 1) * (last - start)) / bins);
    let peak = 0;
    for (const channel of pcm.channels)
      for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(channel[j] ?? 0));
    peaks.push(Math.min(1, peak));
  }
  if (!bins) return "";
  const maximum = peaks.reduce((max, p) => Math.max(max, p), 0.01);
  const line = (sign: number, i: number) =>
    `${((i * 1000) / Math.max(1, bins - 1)).toFixed(2)} ${(16 + (sign * 15 * (peaks[i] ?? 0)) / maximum).toFixed(2)}`;
  return (
    "M" +
    peaks.map((_, i) => line(-1, i)).join(" L") +
    " L" +
    peaks.map((_, i) => line(1, bins - 1 - i)).join(" L") +
    " Z"
  );
}

export function MixWave({
  pcm,
  start = 0,
  end = pcm ? frameCount(pcm) : 0,
  columns = 500,
  error,
}: {
  pcm?: PcmBuffer;
  start?: number;
  end?: number;
  columns?: number;
  error?: string;
}) {
  const path = useMemo(
    () => (pcm ? waveformPath(pcm, start, end, columns) : ""),
    [pcm, start, end, columns],
  );
  return path ? (
    <svg className="mix-wave" aria-hidden="true" viewBox="0 0 1000 32" preserveAspectRatio="none">
      <path d={path} />
    </svg>
  ) : (
    <span className="mix-wave-status">{error ? "Audio unavailable" : "Loading waveform…"}</span>
  );
}
