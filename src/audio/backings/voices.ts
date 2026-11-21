import {
  centsToRatio,
  gateEnv,
  mtof,
  mulberry32,
  onePoleCoef,
  polyBlepSaw,
  Svf,
  TWO_PI,
  wrap01,
} from "../dsp.ts";

export interface VoiceNote {
  midi: number;
  vel: number;
  holdFrames: number;
  /** holdFrames plus the voice's tail. */
  lengthFrames: number;
  /** Absolute song time of the note start; tempo-synced LFOs and wow use it to stay on the grid. */
  startSec: number;
  seed: number;
}

export interface VoiceCtx {
  sampleRate: number;
  bpm: number;
}

/**
 * A voice must assign every index in [0, lengthFrames) of `l` (and of `r` when stereo), so the
 * renderer can reuse scratch buffers without clearing them.
 */
interface Voice {
  tailSec: number;
  stereo: boolean;
  render(n: VoiceNote, ctx: VoiceCtx, l: Float64Array, r: Float64Array): void;
}

const COEF_BLOCK = 16;

const kick: Voice = {
  tailSec: 0.5,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    let ph = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      ph = wrap01(ph + (46 + 125 * Math.exp(-t / 0.032)) / sr);
      const body = Math.sin(TWO_PI * ph) * Math.exp(-t / 0.2);
      const click = (rand() * 2 - 1) * Math.exp(-t / 0.0015) * 0.35;
      l[i] = Math.tanh(1.8 * (body + click)) * 0.95;
    }
  },
};

const kickSoft: Voice = {
  tailSec: 0.4,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    let ph = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      ph = wrap01(ph + (52 + 70 * Math.exp(-t / 0.04)) / sr);
      l[i] = Math.sin(TWO_PI * ph) * Math.exp(-t / 0.22) * Math.min(1, t / 0.002);
    }
  },
};

const snare: Voice = {
  tailSec: 0.35,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const hp = new Svf();
    hp.set(1600, 0.7, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      hp.tick(rand() * 2 - 1);
      const noise = hp.hp * Math.exp(-t / 0.11);
      const body =
        Math.sin(TWO_PI * 185 * t) * Math.exp(-t / 0.05) +
        0.35 * Math.sin(TWO_PI * 330 * t) * Math.exp(-t / 0.03);
      l[i] = Math.tanh(1.4 * (0.75 * noise + 0.6 * body));
    }
  },
};

const CLAP_BURSTS = [0, 0.011, 0.023] as const;

const clap: Voice = {
  tailSec: 0.3,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const bp = new Svf();
    bp.set(1150, 1.4, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      let env = 0;
      for (const b of CLAP_BURSTS) {
        if (t >= b) env = Math.max(env, Math.exp(-(t - b) / 0.006));
      }
      if (t >= 0.03) env = Math.max(env, 0.55 * Math.exp(-(t - 0.03) / 0.1));
      bp.tick(rand() * 2 - 1);
      l[i] = bp.bpNorm * env * 2.6;
    }
  },
};

const noiseHit = (cutoff: number, decaySec: number, gain: number): Voice => ({
  tailSec: decaySec * 4,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const hp = new Svf();
    hp.set(cutoff, 0.7, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      hp.tick(rand() * 2 - 1);
      l[i] = hp.hp * Math.exp(-i / sr / decaySec) * gain;
    }
  },
});

const rim: Voice = {
  tailSec: 0.08,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const bp = new Svf();
    bp.set(2400, 2, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      bp.tick(rand() * 2 - 1);
      l[i] =
        0.6 * Math.sin(TWO_PI * 1650 * t) * Math.exp(-t / 0.01) +
        0.7 * bp.bpNorm * Math.exp(-t / 0.018);
    }
  },
};

const shaker: Voice = {
  tailSec: 0.12,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const bp = new Svf();
    bp.set(6500, 1.2, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      bp.tick(rand() * 2 - 1);
      l[i] = bp.bpNorm * Math.min(1, t / 0.012) * Math.exp(-t / 0.045);
    }
  },
};

const crash: Voice = {
  tailSec: 2.5,
  stereo: true,
  render(n, { sampleRate: sr }, l, r) {
    const rand = mulberry32(n.seed);
    const hpL = new Svf();
    const hpR = new Svf();
    hpL.set(4200, 0.7, sr);
    hpR.set(4600, 0.7, sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.001) * (0.75 * Math.exp(-t / 0.9) + 0.25 * Math.exp(-t / 0.08));
      hpL.tick(rand() * 2 - 1);
      hpR.tick(rand() * 2 - 1);
      l[i] = hpL.hp * env;
      r[i] = hpR.hp * env;
    }
  },
};

const bass808: Voice = {
  tailSec: 0.12,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const f0 = mtof(n.midi);
    const attack = Math.round(0.003 * sr);
    let ph = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      ph = wrap01(ph + (f0 * (1 + 0.35 * Math.exp(-t / 0.035))) / sr);
      const amp = Math.exp(-t / 1.6) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
      l[i] = (Math.tanh(2.6 * Math.sin(TWO_PI * ph)) / Math.tanh(2.6)) * amp;
    }
  },
};

const warmBass: Voice = {
  tailSec: 0.15,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const f = mtof(n.midi);
    const attack = Math.round(0.012 * sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      const w = TWO_PI * f * t;
      const tone = Math.sin(w) + 0.3 * Math.sin(2 * w) + 0.12 * Math.sin(3 * w);
      l[i] = tone * 0.75 * Math.exp(-t / 1.4) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

const houseBass: Voice = {
  tailSec: 0.06,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const f = mtof(n.midi);
    const dt = f / sr;
    const lp = new Svf();
    const attack = Math.round(0.003 * sr);
    let ph = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      if (i % COEF_BLOCK === 0) lp.set(170 + 1500 * Math.exp(-t / 0.07), 1.2, sr);
      ph = wrap01(ph + dt);
      lp.tick(polyBlepSaw(ph, dt));
      const sub = Math.sin(TWO_PI * ph);
      l[i] = (0.7 * lp.lp + 0.55 * sub) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

/** Tempo-synced LFO rates in beats; each wobble or growl note picks one from its seed. */
const WOBBLE_RATES = [0.5, 1 / 3, 0.25, 1] as const;
const GROWL_RATES = [0.5, 0.25, 0.75] as const;

const pickRate = (rates: readonly number[], seed: number): number =>
  rates[Math.floor(mulberry32(seed)() * rates.length)] ?? 0.5;

const lfoAt = (absSec: number, periodSec: number): number =>
  0.5 - 0.5 * Math.cos(TWO_PI * wrap01(absSec / periodSec));

const wobble: Voice = {
  tailSec: 0.05,
  stereo: false,
  render(n, { sampleRate: sr, bpm }, l) {
    const f = mtof(n.midi);
    const periodSec = (pickRate(WOBBLE_RATES, n.seed) * 60) / bpm;
    const dtA = f / sr;
    const dtB = (f * centsToRatio(12)) / sr;
    const dtC = f / 2 / sr;
    const lp = new Svf();
    const attack = Math.round(0.004 * sr);
    let a = 0;
    let b = 0.33;
    let c = 0.71;
    let sub = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      if (i % COEF_BLOCK === 0) {
        lp.set(90 * 2 ** (6.5 * lfoAt(n.startSec + i / sr, periodSec)), 3.2, sr);
      }
      a = wrap01(a + dtA);
      b = wrap01(b + dtB);
      c = wrap01(c + dtC);
      sub = wrap01(sub + dtA);
      lp.tick(polyBlepSaw(a, dtA) + polyBlepSaw(b, dtB) + 0.8 * polyBlepSaw(c, dtC));
      const out = 0.55 * Math.tanh(1.8 * lp.lp) + 0.5 * Math.sin(TWO_PI * sub);
      l[i] = out * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

const growl: Voice = {
  tailSec: 0.05,
  stereo: false,
  render(n, { sampleRate: sr, bpm }, l) {
    const f = mtof(n.midi);
    const periodSec = (pickRate(GROWL_RATES, n.seed) * 60) / bpm;
    const formant = new Svf();
    const body = new Svf();
    body.set(2600, 0.7, sr);
    const attack = Math.round(0.004 * sr);
    let pc = 0;
    let pm = 0;
    let lfo = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      if (i % COEF_BLOCK === 0) {
        lfo = lfoAt(n.startSec + t, periodSec);
        formant.set(320 * 2 ** (2.4 * lfo), 4.5, sr);
      }
      const pitch = f * (1 + 0.5 * Math.exp(-t / 0.02));
      pc = wrap01(pc + pitch / sr);
      pm = wrap01(pm + (2 * pitch) / sr);
      const fm = Math.sin(TWO_PI * pc + (1.2 + 4.5 * lfo) * Math.sin(TWO_PI * pm));
      const dist = Math.tanh(3 * fm);
      formant.tick(dist);
      body.tick(dist);
      const out = 0.75 * formant.bpNorm + 0.3 * body.lp + 0.5 * Math.sin(TWO_PI * pc);
      l[i] = out * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

const SUPERSAW_CENTS = [-24, -15, -7, 0, 7, 15, 24] as const;
const SUPERSAW_NORM = 0.42 / Math.sqrt(SUPERSAW_CENTS.length);

const supersaw: Voice = {
  tailSec: 0.3,
  stereo: true,
  render(n, { sampleRate: sr }, l, r) {
    const f = mtof(n.midi);
    const rand = mulberry32(n.seed);
    const count = SUPERSAW_CENTS.length;
    const phases = new Float64Array(count);
    const dts = new Float64Array(count);
    for (let v = 0; v < count; v++) {
      phases[v] = rand();
      dts[v] = (f * centsToRatio(SUPERSAW_CENTS[v] ?? 0)) / sr;
    }
    const lpL = new Svf();
    const lpR = new Svf();
    lpL.set(5200, 0.7, sr);
    lpR.set(5200, 0.7, sr);
    const attack = Math.round(0.01 * sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      let left = 0;
      let right = 0;
      for (let v = 0; v < count; v++) {
        const dt = dts[v] ?? 0;
        const ph = wrap01((phases[v] ?? 0) + dt);
        phases[v] = ph;
        const s = polyBlepSaw(ph, dt);
        // Odd voices lean left, even voices lean right; the centre voice feeds both.
        if (v === 3) {
          left += s;
          right += s;
        } else if (v % 2 === 1) {
          left += s;
          right += 0.4 * s;
        } else {
          left += 0.4 * s;
          right += s;
        }
      }
      lpL.tick(left);
      lpR.tick(right);
      const env = gateEnv(i, attack, n.holdFrames, n.lengthFrames) * SUPERSAW_NORM;
      l[i] = lpL.lp * env;
      r[i] = lpR.lp * env;
    }
  },
};

const PAD_CENTS = [-13, -5, 6, 14] as const;

const pad: Voice = {
  tailSec: 0.9,
  stereo: true,
  render(n, { sampleRate: sr }, l, r) {
    const f = mtof(n.midi);
    const rand = mulberry32(n.seed);
    const phases = PAD_CENTS.map(() => rand());
    const dts = PAD_CENTS.map((c) => (f * centsToRatio(c)) / sr);
    const lpL = new Svf();
    const lpR = new Svf();
    lpL.set(1300, 0.8, sr);
    lpR.set(1300, 0.8, sr);
    const attack = Math.round(0.35 * sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      let left = 0;
      let right = 0;
      for (let v = 0; v < 4; v++) {
        const dt = dts[v] ?? 0;
        const ph = wrap01((phases[v] ?? 0) + dt);
        phases[v] = ph;
        const s = polyBlepSaw(ph, dt);
        if (v % 2 === 0) left += s;
        else right += s;
      }
      lpL.tick(left);
      lpR.tick(right);
      const env = gateEnv(i, attack, n.holdFrames, n.lengthFrames) * 0.3;
      l[i] = lpL.lp * env;
      r[i] = lpR.lp * env;
    }
  },
};

/** Karplus-Strong string: noise burst in a tuned, damped delay loop. */
const pluck: Voice = {
  tailSec: 0.35,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const period = sr / mtof(n.midi);
    // Loop delay = N + 0.5 (two-point average) + frac (allpass); keep frac in the allpass's accurate range.
    let len = Math.floor(period - 0.5);
    let frac = period - 0.5 - len;
    if (frac < 0.1) {
      len -= 1;
      frac += 1;
    }
    const apCoef = (1 - frac) / (1 + frac);
    const line = new Float64Array(len);
    const pick = 0.35 + 0.5 * n.vel;
    let smooth = 0;
    let mean = 0;
    for (let i = 0; i < len; i++) {
      smooth += pick * (rand() * 2 - 1 - smooth);
      line[i] = smooth;
      mean += smooth;
    }
    mean /= len;
    for (let i = 0; i < len; i++) line[i] = (line[i] ?? 0) - mean;
    let idx = 0;
    let prev = 0;
    let apX = 0;
    let apY = 0;
    const tone = new Svf();
    tone.set(3800, 0.7, sr);
    const sustain = 0.9965;
    for (let i = 0; i < n.lengthFrames; i++) {
      const x = line[idx] ?? 0;
      const avg = 0.5 * (x + prev);
      prev = x;
      const ap = apCoef * avg + apX - apCoef * apY;
      apX = avg;
      apY = ap;
      line[idx] = ap * sustain;
      idx = idx + 1 === len ? 0 : idx + 1;
      tone.tick(x);
      l[i] = tone.lp * 0.9 * gateEnv(i, 1, n.holdFrames, n.lengthFrames);
    }
  },
};

const epiano: Voice = {
  tailSec: 0.35,
  stereo: true,
  render(n, { sampleRate: sr }, l, r) {
    const f = mtof(n.midi);
    const attack = Math.round(0.003 * sr);
    const dark = onePoleCoef(3200, sr);
    const index0 = 0.5 + 1.4 * n.vel;
    let pc = 0;
    let lp = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      const abs = n.startSec + t;
      // Slow shared pitch drift: the tape "wow" that makes it read as lo-fi.
      const wow = 1 + 0.0028 * Math.sin(TWO_PI * 0.55 * abs);
      pc = wrap01(pc + (f * wow) / sr);
      const index = index0 * Math.exp(-t / 0.35) + 0.25;
      const s = Math.sin(TWO_PI * pc + index * Math.sin(TWO_PI * pc));
      lp += dark * (s - lp);
      const amp = 0.55 * Math.exp(-t / 1.8) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
      const trem = 0.18 * Math.sin(TWO_PI * 4.2 * abs);
      l[i] = lp * amp * (1 + trem);
      r[i] = lp * amp * (1 - trem);
    }
  },
};

const stab: Voice = {
  tailSec: 0.1,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const f = mtof(n.midi);
    const dts = [f / sr, (f * centsToRatio(9)) / sr, (f * centsToRatio(-9)) / sr];
    const phases = [0, 0.37, 0.71];
    const lp = new Svf();
    const attack = Math.round(0.002 * sr);
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      if (i % COEF_BLOCK === 0) lp.set(600 + 3800 * Math.exp(-t / 0.09), 1.3, sr);
      let s = 0;
      for (let v = 0; v < 3; v++) {
        const dt = dts[v] ?? 0;
        const ph = wrap01((phases[v] ?? 0) + dt);
        phases[v] = ph;
        s += polyBlepSaw(ph, dt);
      }
      lp.tick(s);
      l[i] = lp.lp * 0.3 * Math.exp(-t / 0.35) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

const bell: Voice = {
  tailSec: 1.2,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const f = mtof(n.midi);
    const attack = Math.round(0.001 * sr);
    let pc = 0;
    let pm = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      const t = i / sr;
      pc = wrap01(pc + f / sr);
      pm = wrap01(pm + (4 * f) / sr);
      const index = 2.2 * Math.exp(-t / 0.22);
      const s =
        Math.sin(TWO_PI * pc + index * Math.sin(TWO_PI * pm)) +
        0.2 * Math.sin(TWO_PI * 2 * pc) * Math.exp(-t / 0.4);
      l[i] = s * 0.5 * Math.exp(-t / 0.8) * gateEnv(i, attack, n.holdFrames, n.lengthFrames);
    }
  },
};

const riser: Voice = {
  tailSec: 0.02,
  stereo: true,
  render(n, { sampleRate: sr }, l, r) {
    const rand = mulberry32(n.seed);
    const bpL = new Svf();
    const bpR = new Svf();
    let progress = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      if (i % COEF_BLOCK === 0) {
        progress = Math.min(1, i / n.holdFrames);
        const cutoff = 250 * 2 ** (5 * progress);
        bpL.set(cutoff, 2, sr);
        bpR.set(cutoff * 1.06, 2, sr);
      }
      bpL.tick(rand() * 2 - 1);
      bpR.tick(rand() * 2 - 1);
      const amp = progress * progress;
      l[i] = bpL.bpNorm * amp;
      r[i] = bpR.bpNorm * amp;
    }
  },
};

const vinyl: Voice = {
  tailSec: 0.02,
  stereo: false,
  render(n, { sampleRate: sr }, l) {
    const rand = mulberry32(n.seed);
    const hiss = onePoleCoef(2500, sr);
    let h = 0;
    let crackle = 0;
    for (let i = 0; i < n.lengthFrames; i++) {
      h += hiss * (rand() * 2 - 1 - h);
      if (rand() < 0.0007) crackle += (rand() < 0.5 ? -1 : 1) * rand() ** 2;
      crackle *= 0.55;
      l[i] = 0.12 * h + crackle;
    }
  },
};

export const VOICES = {
  kick,
  kickSoft,
  snare,
  clap,
  hat: noiseHit(7500, 0.028, 0.7),
  openHat: noiseHit(7000, 0.2, 0.55),
  rim,
  shaker,
  crash,
  bass808,
  warmBass,
  houseBass,
  wobble,
  growl,
  supersaw,
  pad,
  pluck,
  epiano,
  stab,
  bell,
  riser,
  vinyl,
} satisfies Record<string, Voice>;

export type VoiceName = keyof typeof VOICES;
