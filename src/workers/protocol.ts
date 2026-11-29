import type { BackingId } from "../domain/ids.ts";
import type { Mix, Take } from "../domain/mix.ts";
import type { Delivery, LineAnalysis, Meter, RhymeResult } from "../prosody/types.ts";

/** Planar PCM as it crosses the worker boundary; the channel buffers are transferred. */
export interface PcmMessage {
  sampleRate: number;
  channels: Float32Array[];
}

export type AudioRequest =
  | { id: number; kind: "render"; backingId: BackingId }
  /** A short audition from the given bar, or from the hook when omitted. */
  | { id: number; kind: "preview"; backingId: BackingId; bars: number; fromBar?: number }
  | {
      id: number;
      kind: "mixdown";
      mix: Mix;
      takes: { take: Take; pcm: PcmMessage }[];
    };

export type MixdownStage = "rendering backing" | "mixing" | "encoding";

export type AudioResponse =
  | { id: number; kind: "pcm"; pcm: PcmMessage }
  | { id: number; kind: "progress"; stage: MixdownStage }
  | { id: number; kind: "wav"; bytes: Uint8Array; seconds: number }
  | { id: number; kind: "error"; message: string };

export interface AssistResult {
  line: LineAnalysis;
  rhymes: RhymeResult;
  deliveries: Delivery[];
}

export type ProsodyRequest =
  | { id: number; kind: "warm" }
  | { id: number; kind: "assist"; line: string; word: string; meter: Meter };

export type ProsodyResponse =
  | { id: number; kind: "ready" }
  | { id: number; kind: "assist"; result: AssistResult }
  | { id: number; kind: "error"; message: string };
