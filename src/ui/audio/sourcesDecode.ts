import type { SourcesDecodeResult } from "../../workers/sourcesDecode.worker";
export function decodeLargeWav(bytes: ArrayBuffer): Promise<SourcesDecodeResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../../workers/sourcesDecode.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent<SourcesDecodeResult>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("Could not decode this recording."));
    };
    worker.postMessage(bytes, [bytes]);
  });
}
