import type { PcmBuffer } from "../audio/pcm";
import { decodeWav } from "../audio/wav";

export type SourcesDecodeResult = { pcm: PcmBuffer } | { unsupported: ArrayBuffer };
addEventListener("message", (event: MessageEvent<ArrayBuffer>) => {
  const bytes = event.data;
  try {
    const pcm = decodeWav(new Uint8Array(bytes));
    postMessage({ pcm } satisfies SourcesDecodeResult, {
      transfer: pcm.channels.map((c) => c.buffer),
    });
  } catch {
    // Browser-native codecs can handle WAV variants outside the PCM reader's formats.
    postMessage({ unsupported: bytes } satisfies SourcesDecodeResult, { transfer: [bytes] });
  }
});
