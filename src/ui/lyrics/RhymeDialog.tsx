import { type ReactNode, useLayoutEffect, useRef } from "react";

/** The handle and the spring share one presentation position in pixels and velocity in px/s. */
export function RhymeDialog({
  label,
  onDismiss,
  onInline,
  children,
}: {
  label: string;
  onDismiss: () => void;
  onInline: () => void;
  children: (close: () => void, collapse: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const leave = useRef<(finish: () => void) => void>(() => {});
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);

  useLayoutEffect(() => {
    const sheet = dialog.current;
    const grip = handle.current;
    if (!sheet || !grip) return;
    if (!sheet.open) sheet.showModal();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const travel = () => sheet.offsetHeight + 8;
    let y = travel();
    let velocity = 0;
    let frame = 0;
    let drag: { id: number; offset: number; samples: { y: number; time: number }[] } | null = null;

    function paint() {
      sheet?.style.setProperty("transform", motion.matches ? "none" : `translateY(${y}px)`);
      sheet?.style.setProperty("--reveal", String(Math.max(0, Math.min(1, 1 - y / travel()))));
    }
    function settle(destination: number, after?: () => void) {
      cancelAnimationFrame(frame);
      let previous = performance.now();
      function step(time: number) {
        const dt = Math.max(0, (time - previous) / 1000);
        previous = time;
        const offset = y - destination;
        if (motion.matches) {
          // A 140ms opacity fade, including when the preference changes mid-gesture.
          y -= Math.sign(offset) * Math.min(Math.abs(offset), (travel() * dt) / 0.14);
          velocity = 0;
        } else {
          // Exact critically damped oscillator. Retarget from the last painted position.
          const omega = 23;
          const rate = velocity + omega * offset;
          const decay = Math.exp(-omega * dt);
          y = destination + (offset + rate * dt) * decay;
          velocity = (velocity - omega * rate * dt) * decay;
        }
        // A fast release can carry even a critically damped spring past its end stop.
        const crossedStop = offset * (y - destination) < 0;
        if (crossedStop || (Math.abs(y - destination) < 0.4 && Math.abs(velocity) < 4)) {
          y = destination;
          velocity = 0;
          paint();
          if (after) {
            sheet?.close();
            after();
          }
        } else {
          paint();
          frame = requestAnimationFrame(step);
        }
      }
      paint();
      frame = requestAnimationFrame(step);
    }
    leave.current = (after) => settle(travel(), after);
    const down = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || drag) return;
      cancelAnimationFrame(frame);
      grip.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, offset: e.clientY - y, samples: [{ y, time: e.timeStamp }] };
    };
    const move = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      const displacement = e.clientY - drag.offset;
      const next =
        displacement >= 0 ? displacement : displacement / (1 + Math.abs(displacement) / 20);
      y = next;
      drag.samples = drag.samples.filter(({ time }) => e.timeStamp - time < 90);
      const first = drag.samples[0];
      velocity = first ? ((y - first.y) * 1000) / Math.max(1, e.timeStamp - first.time) : 0;
      drag.samples.push({ y, time: e.timeStamp });
      paint();
    };
    const up = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      if (e.timeStamp - (drag.samples.at(-1)?.time ?? 0) > 100) velocity = 0;
      drag = null;
      if (e.type === "pointerup" && y + velocity * 0.15 > travel() * 0.37) {
        leave.current(() => dismiss.current());
      } else settle(0);
    };
    const events = new AbortController();
    const options = { signal: events.signal };
    grip.addEventListener("pointerdown", down, options);
    grip.addEventListener("pointermove", move, options);
    grip.addEventListener("pointerup", up, options);
    grip.addEventListener("lostpointercapture", up, options);
    grip.addEventListener("pointercancel", up, options);
    settle(0);
    return () => {
      cancelAnimationFrame(frame);
      events.abort();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      className="rhyme-dialog"
      onCancel={(event) => {
        event.preventDefault();
        leave.current(onDismiss);
      }}
    >
      <div ref={handle} className="sheet-grip" aria-hidden="true">
        <span />
      </div>
      {children(
        () => leave.current(onDismiss),
        () => leave.current(onInline),
      )}
    </dialog>
  );
}
