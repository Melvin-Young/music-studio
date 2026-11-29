import { useEffect, useRef, useState } from "react";
import { secondsToTicks, ticksToSeconds } from "../domain/ids.ts";
import { audioContext, bpmOf, cueMix, playMix, stop, transport } from "./audio/engine.ts";
import { Icon } from "./components/Icon.tsx";
import { PillButton } from "./components/PillButton.tsx";
import type { Recorder } from "./recording.ts";
import type { WorkspaceState } from "./state/workspace.ts";

export function MixPunch({
  state,
  recorder,
  beats,
}: {
  state: WorkspaceState;
  recorder: Recorder;
  beats: number;
}) {
  const [armed, setArmed] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const recording = recorder.status.kind === "recording" && !!controller.current;
  const recordRef = useRef(recorder);
  recordRef.current = recorder;
  useEffect(
    () => () => {
      controller.current?.abort();
      if (controller.current && recordRef.current.status.kind === "recording")
        recordRef.current.stop();
    },
    [],
  );
  const punch = () => {
    const ctx = audioContext();
    const bpm = bpmOf(state.mix.backingId);
    const placement = secondsToTicks(transport.position(), bpm);
    const from = ticksToSeconds(placement, bpm);
    const duration = transport.getState().duration;
    cueMix(from, duration);
    const control = new AbortController();
    controller.current = control;
    recorder.startPunch({
      placement,
      signal: control.signal,
      countIn: async () => {
        let downbeat: number | undefined;
        await playMix({ ...state.mix, takes: [] }, [], from, {
          beats,
          beatSeconds: 60 / bpm,
          onScheduled: (at) => {
            downbeat = at;
          },
        });
        control.signal.throwIfAborted();
        if (downbeat === undefined)
          throw new Error(transport.getState().error ?? "Count-in interrupted.");
        const at = downbeat;
        while (ctx.currentTime < at) {
          control.signal.throwIfAborted();
          if (transport.getState().target?.kind !== "mix") throw new Error("Count-in interrupted.");
          setCount(Math.min(beats, Math.ceil(((at - ctx.currentTime) * bpm) / 60)));
          await new Promise((resolve) =>
            setTimeout(resolve, Math.max(1, Math.min(25, (at - ctx.currentTime) * 1000))),
          );
        }
        setCount(null);
      },
      onStop: () => {
        stop();
        controller.current = null;
        setCount(null);
        setArmed(false);
      },
    });
  };
  if (!armed)
    return (
      <PillButton disabled={recorder.status.kind !== "idle"} onClick={() => setArmed(true)}>
        <Icon name="mic" />
        Arm punch-in
      </PillButton>
    );
  return (
    <div className="mix-punch">
      <p>
        Wear headphones to keep the backing out of your recording. Start after the one-bar count-in.
      </p>
      <div className="row">
        {recording ? (
          <PillButton variant="primary" onClick={recorder.stop}>
            Stop punch-in
          </PillButton>
        ) : (
          <>
            <PillButton
              variant="primary"
              disabled={recorder.status.kind !== "idle"}
              onClick={punch}
            >
              <Icon name="mic" />
              Record at playhead
            </PillButton>
            <PillButton
              onClick={() => {
                controller.current?.abort();
                if (controller.current) stop();
                setArmed(false);
              }}
            >
              Cancel
            </PillButton>
          </>
        )}
      </div>
      <span role="status">
        {count
          ? `Count in · ${count}`
          : recording
            ? "Recording a new take"
            : recorder.status.kind === "starting"
              ? "Preparing microphone…"
              : ""}
      </span>
    </div>
  );
}
