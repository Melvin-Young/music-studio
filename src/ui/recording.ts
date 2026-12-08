import { useCallback, useEffect, useRef, useState } from "react";
import { waveformPeaks } from "../audio/sourcesWaveform";
import { sampleFrame, type Tick } from "../domain/ids.ts";
import { audioContext, decodeRecording } from "./audio/engine.ts";
import type { WorkspaceStore } from "./state/store.ts";

export type RecorderStatus =
  | { kind: "idle"; error: string | null }
  | { kind: "starting" }
  | { kind: "recording"; startedAt: number }
  | { kind: "saving" };

export interface PunchOptions {
  placement: Tick;
  signal: AbortSignal;
  countIn: () => Promise<void>;
  onStop: () => void;
}

export interface Recorder {
  status: RecorderStatus;
  elapsedMs: number;
  /** Input level in [0, 1] while recording. */
  level: number;
  start(): void;
  startPunch(punch: PunchOptions): void;
  stop(): void;
}

const timeLabel = (date: Date) =>
  date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Decodes an imported or recorded file and queues it as a new audio source. */
export async function recordingInput(blob: Blob, label: string) {
  const mimeType = blob.type || "application/octet-stream";
  const pcm = await decodeRecording(await blob.arrayBuffer(), mimeType);
  return {
    bytes: blob,
    peaks: waveformPeaks(pcm),
    mimeType,
    sampleRate: pcm.sampleRate,
    lengthFrames: sampleFrame(pcm.channels[0]?.length ?? 0),
    label,
  };
}

export async function addRecording(
  store: WorkspaceStore,
  blob: Blob,
  label: string,
  placement?: Tick,
) {
  store.dispatch({
    kind: "write",
    write: {
      kind: "addAudio",
      ...(placement === undefined ? {} : { placement }),
      ...(await recordingInput(blob, label)),
    },
  });
}

export function useRecorder(store: WorkspaceStore): Recorder {
  const [status, setStatus] = useState<RecorderStatus>({ kind: "idle", error: null });
  const [elapsedMs, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const session = useRef<{ recorder: MediaRecorder; stream: MediaStream; frame: number } | null>(
    null,
  );

  const release = useCallback(() => {
    const current = session.current;
    if (!current) return;
    cancelAnimationFrame(current.frame);
    for (const track of current.stream.getTracks()) track.stop();
    session.current = null;
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(
    async (punch?: PunchOptions) => {
      if (session.current) return;
      setStatus({ kind: "starting" });
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: punch
            ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
            : true,
        });
        if (punch?.signal.aborted) {
          for (const track of stream.getTracks()) track.stop();
          setStatus({ kind: "idle", error: null });
          return;
        }
        const recorder = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        session.current = { recorder, stream, frame: 0 };
        if (punch) {
          await punch.countIn();
          punch.signal.throwIfAborted();
        }
        const startedAt = Date.now();
        recorder.ondataavailable = (event) => chunks.push(event.data);
        recorder.onstop = async () => {
          punch?.onStop();
          release();
          setLevel(0);
          setStatus({ kind: "saving" });
          try {
            const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
            await addRecording(
              store,
              blob,
              `${punch ? "Punch-in" : "Voice memo"} ${timeLabel(new Date(startedAt))}`,
              punch?.placement,
            );
            setStatus({ kind: "idle", error: null });
          } catch (error) {
            setStatus({ kind: "idle", error: `The recording could not be read: ${String(error)}` });
          }
        };

        const ctx = audioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const tick = () => {
          analyser.getFloatTimeDomainData(samples);
          let peak = 0;
          for (const s of samples) peak = Math.max(peak, Math.abs(s));
          setLevel(peak);
          setElapsed(Date.now() - startedAt);
          if (session.current) session.current.frame = requestAnimationFrame(tick);
        };
        session.current = { recorder, stream, frame: requestAnimationFrame(tick) };
        recorder.start();
        setElapsed(0);
        setStatus({ kind: "recording", startedAt });
      } catch (error) {
        punch?.onStop();
        release();
        if (punch?.signal.aborted) {
          setStatus({ kind: "idle", error: null });
          return;
        }
        const denied = error instanceof DOMException && error.name === "NotAllowedError";
        setStatus({
          kind: "idle",
          error: denied
            ? "Microphone access is off. Allow it in the browser settings to record."
            : `Recording could not start: ${String(error)}`,
        });
      }
    },
    [release, store],
  );

  const stop = useCallback(() => {
    const recorder = session.current?.recorder;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  return {
    status,
    elapsedMs,
    level,
    start: () => void start(),
    startPunch: (punch) => void start(punch),
    stop,
  };
}

export const formatClock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${(whole % 60).toString().padStart(2, "0")}`;
};
