import type { PcmBuffer } from "./pcm";

export function waveformPeaks(pcm: PcmBuffer): number[] {
  const count = 80;
  const bars = Array.from({ length: count }, (_, i) => {
    let peak = 0;
    for (const channel of pcm.channels) {
      const start = Math.floor((i * channel.length) / count);
      const end = Math.floor(((i + 1) * channel.length) / count);
      const stride = Math.max(1, Math.floor((end - start) / 256));
      for (let j = start; j < end; j += stride) peak = Math.max(peak, Math.abs(channel[j] ?? 0));
    }
    return peak;
  });
  const max = Math.max(...bars, 0.01);
  return bars.map((p) => p / max);
}
