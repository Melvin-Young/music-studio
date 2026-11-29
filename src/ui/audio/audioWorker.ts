import type { PcmBuffer } from "../../audio/pcm.ts";
import type { BackingId } from "../../domain/ids.ts";
import type { Mix, Take } from "../../domain/mix.ts";
import type { AudioRequest, AudioResponse, MixdownStage } from "../../workers/protocol.ts";

import { prepareVocal } from "./MixVocal.ts";

type Body<K extends AudioRequest["kind"]> = Omit<Extract<AudioRequest, { kind: K }>, "id">;

interface Pending {
  resolve: (response: AudioResponse) => void;
  reject: (error: Error) => void;
  onProgress?: (stage: MixdownStage) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function request<K extends AudioRequest["kind"]>(
  body: Body<K>,
  transfer: Transferable[] = [],
  onProgress?: (stage: MixdownStage) => void,
): Promise<AudioResponse> {
  if (worker === null) {
    worker = new Worker(new URL("../../workers/audio.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("message", (event: MessageEvent<AudioResponse>) => {
      const response = event.data;
      const waiter = pending.get(response.id);
      if (!waiter) return;
      if (response.kind === "progress") return waiter.onProgress?.(response.stage);
      pending.delete(response.id);
      if (response.kind === "error") waiter.reject(new Error(response.message));
      else waiter.resolve(response);
    });
  }
  const id = nextId++;
  const { promise, resolve, reject } = deferred<AudioResponse>();
  pending.set(id, { resolve, reject, ...(onProgress ? { onProgress } : {}) });
  worker.postMessage({ ...body, id }, transfer);
  return promise;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const expectPcm = (response: AudioResponse): PcmBuffer => {
  if (response.kind !== "pcm") throw new Error(`expected pcm, got ${response.kind}`);
  return response.pcm;
};

const fullRenders = new Map<BackingId, Promise<PcmBuffer>>();
const previews = new Map<BackingId, Promise<PcmBuffer>>();

/** Memoizes a render per backing, forgetting failures so the next attempt retries. */
function cached(
  cache: Map<BackingId, Promise<PcmBuffer>>,
  backingId: BackingId,
  render: () => Promise<PcmBuffer>,
): Promise<PcmBuffer> {
  let pending = cache.get(backingId);
  if (!pending) {
    pending = render();
    cache.set(backingId, pending);
    pending.catch(() => cache.delete(backingId));
  }
  return pending;
}

/** The whole backing, rendered once per page. */
export const renderBacking = (backingId: BackingId): Promise<PcmBuffer> =>
  cached(fullRenders, backingId, () =>
    request<"render">({ kind: "render", backingId }).then(expectPcm),
  );

const PREVIEW_BARS = 8;

/** A few bars from the hook: quick to render, so an audition starts at once. */
export const renderPreview = (backingId: BackingId): Promise<PcmBuffer> =>
  cached(previews, backingId, () =>
    request<"preview">({ kind: "preview", backingId, bars: PREVIEW_BARS }).then(expectPcm),
  );

export interface Rendered {
  bytes: Uint8Array;
  seconds: number;
}

export async function exportMix(
  mix: Mix,
  takes: { take: Take; pcm: PcmBuffer }[],
  onProgress: (stage: MixdownStage) => void,
): Promise<Rendered> {
  const prepared = await Promise.all(takes.map(({ take, pcm }) => prepareVocal(take, pcm)));
  const copies = prepared.map(({ take, pcm }) => ({
    take,
    pcm: { sampleRate: pcm.sampleRate, channels: pcm.channels.map((c) => c.slice()) },
  }));
  const response = await request<"mixdown">(
    { kind: "mixdown", mix, takes: copies },
    copies.flatMap(({ pcm }) => pcm.channels.map((c) => c.buffer)),
    onProgress,
  );
  if (response.kind !== "wav") throw new Error(`expected wav, got ${response.kind}`);
  return { bytes: response.bytes, seconds: response.seconds };
}
