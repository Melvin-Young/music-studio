const LOOKAHEAD_SEC = 0.005;
const RELEASE_SEC = 0.1;

/** Largest float32 value <= x (x > 0), so storing a limited sample in a Float32Array cannot round past the ceiling. */
const float32AtOrBelow = (x: number): number => {
  const f = new Float32Array([x]);
  if ((f[0] ?? 0) > x) new Uint32Array(f.buffer)[0] = (new Uint32Array(f.buffer)[0] ?? 0) - 1;
  return f[0] ?? 0;
};

/**
 * Offline lookahead peak limiter, in place. Gain is the forward-looking minimum of the required gain
 * over the lookahead window, released exponentially, then smoothed by a moving average over the
 * same window. Every gain averaged into a peak's frame is itself at or below that peak's
 * requirement, so the ceiling holds without delaying the signal. Audio that never exceeds the
 * ceiling passes through bit-identical.
 */
export const limitInPlace = (
  channels: readonly Float64Array[],
  sampleRate: number,
  ceiling: number,
): void => {
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return;
  const limit = float32AtOrBelow(ceiling);
  const window = Math.max(1, Math.round(LOOKAHEAD_SEC * sampleRate));
  const release = 1 - Math.exp(-1 / (RELEASE_SEC * sampleRate));

  const required = (i: number): number => {
    if (i >= frames) return 1;
    let peak = 0;
    for (const ch of channels) peak = Math.max(peak, Math.abs(ch[i] ?? 0));
    return peak > limit ? limit / peak : 1;
  };

  // Monotonic deque for the sliding minimum of required gain over [n, n + window).
  const cap = window + 1;
  const dqIndex = new Int32Array(cap);
  const dqValue = new Float64Array(cap);
  let head = 0;
  let size = 0;

  const averaged = new Float64Array(window);
  let ringPos = 0;
  let sum = 0;
  let released = 1;

  for (let i = 0; i < frames + window - 1; i++) {
    const v = required(i);
    while (size > 0 && (dqValue[(head + size - 1) % cap] ?? 1) >= v) size--;
    dqIndex[(head + size) % cap] = i;
    dqValue[(head + size) % cap] = v;
    size++;
    while ((dqIndex[head] ?? 0) <= i - window) {
      head = (head + 1) % cap;
      size--;
    }
    const n = i - window + 1;
    if (n < 0) continue;
    const held = dqValue[head] ?? 1;
    if (n === 0) {
      // Pretend the gain before the first frame already sat at the first window's minimum.
      released = held;
      averaged.fill(held);
      sum = held * window;
    }
    if (held <= released) released = held;
    else {
      released += release * (held - released);
      if (held - released < 1e-9) released = held;
    }
    sum += released - (averaged[ringPos] ?? 0);
    averaged[ringPos] = released;
    ringPos = (ringPos + 1) % window;
    // Re-summing once per window stops float drift, so gain returns to exactly 1 after limiting.
    if (ringPos === 0) sum = averaged.reduce((a, b) => a + b, 0);
    const gain = Math.min(1, sum / window);
    if (gain === 1) continue;
    for (const ch of channels) {
      ch[n] = Math.min(limit, Math.max(-limit, (ch[n] ?? 0) * gain));
    }
  }
};
