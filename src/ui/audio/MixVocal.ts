import { frameCount, type PcmBuffer } from "../../audio/pcm.ts";
import { sampleFrame } from "../../domain/ids.ts";
import type { Take } from "../../domain/mix.ts";

const processed = new WeakMap<PcmBuffer, { range: string; pcm: Promise<PcmBuffer> }>();

/** Both playback and export use the same processed region. Dry source frames stay untouched. */
export async function prepareVocal(take: Take, source: PcmBuffer) {
  if (!take.vocalChain) return { take, pcm: source };
  const range = `${take.trimStart}-${take.trimEnd}`;
  let entry = processed.get(source);
  if (entry?.range !== range) {
    entry = { range, pcm: processRegion(source, take) };
    processed.set(source, entry);
    const current = entry;
    entry.pcm.catch(() => {
      if (processed.get(source) === current) processed.delete(source);
    });
  }
  const pcm = await entry.pcm;
  return {
    take: { ...take, trimStart: sampleFrame(0), trimEnd: sampleFrame(frameCount(pcm)) },
    pcm,
  };
}

async function processRegion(pcm: PcmBuffer, take: Take): Promise<PcmBuffer> {
  const end = Math.min(take.trimEnd, frameCount(pcm));
  const frames = end - take.trimStart;
  if (frames <= 0) throw new Error("This recording has no audio in the selected range.");
  const rate = pcm.sampleRate;
  const roomFrames = Math.ceil(0.22 * rate);
  const channels = Math.min(2, pcm.channels.length);
  const ctx = new OfflineAudioContext(channels, frames + roomFrames, rate);
  const input = ctx.createBufferSource();
  input.buffer = ctx.createBuffer(channels, frames, rate);
  for (const [c, channel] of pcm.channels.slice(0, channels).entries()) {
    input.buffer.copyToChannel(new Float32Array(channel.subarray(take.trimStart, end)), c);
  }
  const eq = ctx.createBiquadFilter();
  eq.type = "highpass";
  eq.frequency.value = 75;
  eq.Q.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 2;
  comp.attack.value = 0.015;
  comp.release.value = 0.12;
  input.connect(eq).connect(comp).connect(ctx.destination);
  const reverb = ctx.createConvolver();
  const impulse = ctx.createBuffer(1, roomFrames, rate);
  const samples = impulse.getChannelData(0);
  let seed = 41;
  for (let i = 0; i < roomFrames; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    samples[i] = (seed / 2147483648 - 1) * (1 - i / roomFrames) ** 3;
  }
  reverb.buffer = impulse;
  const send = ctx.createGain();
  send.gain.value = 0.12;
  comp.connect(send).connect(reverb).connect(ctx.destination);
  input.start(0);
  const buffer = await ctx.startRendering();
  return {
    sampleRate: rate,
    channels: Array.from({ length: channels }, (_, c) => buffer.getChannelData(c)),
  };
}
