export const TWO_PI = 2 * Math.PI;

/** mulberry32: small, fast, and identical on every JS engine because it is pure 32-bit integer math. */
export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const hashSeed = (...parts: readonly number[]): number => {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return h >>> 0;
};

export const mtof = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export const centsToRatio = (cents: number): number => 2 ** (cents / 1200);

/** Band-limited sawtooth step: removes most aliasing from a naive ramp at the discontinuity. */
export const polyBlepSaw = (phase: number, dt: number): number => {
  let blep = 0;
  if (phase < dt) {
    const t = phase / dt;
    blep = t + t - t * t - 1;
  } else if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    blep = t * t + t + t + 1;
  }
  return 2 * phase - 1 - blep;
};

export const wrap01 = (phase: number): number => phase - Math.floor(phase);

/** Topology-preserving state variable filter (Zavalishin); stable under per-block cutoff sweeps. */
export class Svf {
  lp = 0;
  bp = 0;
  hp = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  private ic1 = 0;
  private ic2 = 0;

  set(cutoff: number, q: number, sampleRate: number): void {
    const g = Math.tan((Math.PI * Math.min(Math.max(cutoff, 10), sampleRate * 0.45)) / sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  /** Band-pass output scaled to unity gain at the centre frequency. */
  get bpNorm(): number {
    return this.bp * this.k;
  }

  tick(x: number): void {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2;
    this.bp = v1;
    this.hp = x - this.k * v1 - v2;
  }
}

export const onePoleCoef = (cutoff: number, sampleRate: number): number =>
  1 - Math.exp((-TWO_PI * cutoff) / sampleRate);

/**
 * Gate envelope: linear attack while held, then a squared ramp to exactly zero at `lengthFrames`,
 * so truncating the note there never clicks.
 */
export const gateEnv = (
  i: number,
  attackFrames: number,
  holdFrames: number,
  lengthFrames: number,
): number => {
  const atHold = Math.min(1, holdFrames / attackFrames);
  if (i < holdFrames) return Math.min(1, i / attackFrames);
  const x = 1 - (i - holdFrames) / Math.max(1, lengthFrames - holdFrames);
  return atHold * x * x;
};
