import { BACKINGS } from "../audio/backings/catalog.ts";
import {
  BACKING_SAMPLE_RATE,
  renderBacking,
  renderBackingPreview,
} from "../audio/backings/render.ts";
import type { BackingSpec } from "../audio/backings/spec.ts";
import { mixdown } from "../audio/mixdown.ts";
import { frameCount, type PcmBuffer } from "../audio/pcm.ts";
import { encodeWav } from "../audio/wav.ts";
import type { BackingId } from "../domain/ids.ts";
import type { AudioRequest, AudioResponse } from "./protocol.ts";

/** Full renders kept for the worker's lifetime; copies go out so the cache keeps its buffers. */
const rendered = new Map<BackingId, PcmBuffer>();

const specOf = (backingId: BackingId): BackingSpec => {
  const spec = BACKINGS.find((b) => b.id === backingId);
  if (!spec) throw new Error(`unknown backing ${backingId}`);
  return spec;
};

const fullRender = (spec: BackingSpec): PcmBuffer => {
  const cached = rendered.get(spec.id);
  if (cached) return cached;
  const pcm = renderBacking(spec);
  rendered.set(spec.id, pcm);
  return pcm;
};

const reply = (message: AudioResponse, transfer: Transferable[] = []) =>
  postMessage(message, { transfer });

const sendPcm = (id: number, pcm: PcmBuffer, copy: boolean) => {
  const channels = copy ? pcm.channels.map((c) => c.slice()) : pcm.channels;
  reply(
    { id, kind: "pcm", pcm: { sampleRate: pcm.sampleRate, channels } },
    channels.map((c) => c.buffer),
  );
};

function handle(request: AudioRequest) {
  switch (request.kind) {
    case "render":
      return sendPcm(request.id, fullRender(specOf(request.backingId)), true);
    case "preview": {
      const spec = specOf(request.backingId);
      return sendPcm(
        request.id,
        renderBackingPreview(spec, request.fromBar ?? spec.hookBar, request.bars),
        false,
      );
    }
    case "mixdown": {
      const { id, mix } = request;
      const spec = mix.backingId === null ? null : specOf(mix.backingId);
      if (spec) reply({ id, kind: "progress", stage: "rendering backing" });
      const backing = spec ? fullRender(spec) : null;
      reply({ id, kind: "progress", stage: "mixing" });
      const pcm = mixdown({
        backing,
        backingSpec: spec,
        backingGainDb: mix.backingGainDb,
        takes: request.takes,
        limiter: mix.limiter,
        sampleRate: BACKING_SAMPLE_RATE,
      });
      reply({ id, kind: "progress", stage: "encoding" });
      const bytes = encodeWav(pcm, { bitDepth: 16 });
      return reply({ id, kind: "wav", bytes, seconds: frameCount(pcm) / pcm.sampleRate }, [
        bytes.buffer,
      ]);
    }
    default: {
      const unreachable: never = request;
      return unreachable;
    }
  }
}

addEventListener("message", (event: MessageEvent<AudioRequest>) => {
  try {
    handle(event.data);
  } catch (error) {
    reply({
      id: event.data.id,
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
