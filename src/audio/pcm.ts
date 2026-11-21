/** Planar float PCM; samples nominally in [-1, 1]. Backing renders are stereo. */
export interface PcmBuffer {
  sampleRate: number;
  channels: Float32Array[];
}

export const frameCount = (pcm: PcmBuffer): number => pcm.channels[0]?.length ?? 0;

export const peakAbs = (pcm: PcmBuffer): number => {
  let peak = 0;
  for (const ch of pcm.channels) {
    for (const s of ch) {
      const a = Math.abs(s);
      if (a > peak) peak = a;
    }
  }
  return peak;
};
