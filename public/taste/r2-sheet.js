// The spring retains both its position and its velocity when the handle is grabbed.
export function rhymeSheet(dialog, onClose) {
  const handle = dialog.querySelector(".handle");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let y = 0;
  let velocity = 0;
  let target = 0;
  let frame = 0;
  let drag = null;
  const travel = () => dialog.offsetHeight + 20;
  function paint() {
    dialog.style.transform = reduced.matches ? "" : `translateY(${y}px)`;
  }
  function settle(destination) {
    cancelAnimationFrame(frame);
    target = destination;
    let time = performance.now();
    function step(now) {
      const dt = Math.min(0.05, (now - time) / 1000);
      time = now;
      // Exact critically damped solution; stable even at variable refresh rates.
      const omega = 21;
      const offset = y - target;
      const rate = velocity + omega * offset;
      const decay = Math.exp(-omega * dt);
      y = target + (offset + rate * dt) * decay;
      velocity = (velocity - omega * rate * dt) * decay;
      if (reduced.matches || (Math.abs(y - target) < 0.35 && Math.abs(velocity) < 4)) {
        y = target;
        velocity = 0;
        paint();
        if (target > 0) dialog.close();
      } else {
        paint();
        frame = requestAnimationFrame(step);
      }
    }
    step(time);
  }
  function close() {
    if (dialog.open) settle(travel());
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(frame);
    drag = null;
    onClose();
  });
  handle.addEventListener("pointerdown", (event) => {
    if (drag || !event.isPrimary) return;
    cancelAnimationFrame(frame);
    handle.setPointerCapture(event.pointerId);
    drag = { origin: event.clientY - y, lastY: y, lastTime: event.timeStamp };
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag || !handle.hasPointerCapture(event.pointerId)) return;
    const delta = event.clientY - drag.origin;
    y = delta >= 0 ? delta : delta / (1 + Math.abs(delta) / 20);
    const dt = Math.max(1, event.timeStamp - drag.lastTime);
    velocity = ((y - drag.lastY) * 1000) / dt;
    drag.lastY = y;
    drag.lastTime = event.timeStamp;
    paint();
  });
  function release(event) {
    if (!drag) return;
    if (event.timeStamp - drag.lastTime > 100) velocity = 0;
    drag = null;
    const dismiss = event.type !== "pointercancel" && y + velocity * 0.15 > travel() * 0.37;
    settle(dismiss ? travel() : 0);
  }
  handle.addEventListener("pointerup", release);
  handle.addEventListener("pointercancel", release);
  return {
    open() {
      if (!dialog.open) {
        dialog.showModal();
        y = travel();
        velocity = 0;
        paint();
      }
      settle(0);
    },
    close,
  };
}
