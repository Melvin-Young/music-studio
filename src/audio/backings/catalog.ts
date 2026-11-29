import type { BackingId } from "../../domain/ids.ts";
import { barSeconds } from "./render.ts";
import type { BackingSpec, Chord, ChordQuality, PartSpec } from "./spec.ts";

export interface CatalogBacking extends BackingSpec {
  genreLabel: string;
  moods: readonly string[];
  tags: readonly string[];
  key?: string;
  durationSeconds: number;
  art: string;
  licence: string;
  source: string;
}

type CatalogDetails = Pick<CatalogBacking, "genreLabel" | "moods" | "tags" | "key" | "art">;

const madeInApp = (spec: BackingSpec, details: CatalogDetails): CatalogBacking => ({
  ...spec,
  ...details,
  durationSeconds: spec.bars * barSeconds(spec),
  licence: "Included for use in your songs",
  source: "Made in-app",
});

const PITCH_CLASS = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  G: 7,
  Ab: 8,
  A: 9,
  Bb: 10,
  B: 11,
} as const;

const chord = (root: keyof typeof PITCH_CLASS, quality: ChordQuality): Chord => ({
  root: PITCH_CLASS[root],
  quality,
});

const held = (barCount: number): string => `x${"-".repeat(barCount * 16 - 1)}`;

const crash: PartSpec = { kind: "once", voice: "crash", gain: 0.35 };
const riser: PartSpec = { kind: "span", voice: "riser", gain: 0.4 };
const roll: PartSpec = { kind: "roll", gain: 0.3 };

const skyline = (() => {
  const pad: PartSpec = { kind: "chords", voice: "pad", steps: held(2), low: 57, gain: 0.28 };
  const arp: PartSpec = {
    kind: "arp",
    voice: "pluck",
    steps: "x.x.x.x.x.x.x.x.",
    low: 62,
    gain: 0.5,
    duck: 0.4,
  };
  const kickFour: PartSpec = { kind: "drum", voice: "kick", steps: "x...x...x...x...", gain: 0.45 };
  const sawStabs: PartSpec = {
    kind: "chords",
    voice: "supersaw",
    steps: "x-..x-..x-..x-..",
    low: 60,
    gain: 0.35,
  };
  const kickHalf: PartSpec = { kind: "drum", voice: "kick", steps: "x.........x.....", gain: 0.5 };
  const snareHalf: PartSpec = {
    kind: "drum",
    voice: "snare",
    steps: "........x.......",
    gain: 0.6,
  };
  const hats: PartSpec = {
    kind: "drum",
    voice: "hat",
    steps: "x.o.x.o.x.o.x.oo",
    gain: 0.3,
    pan: 0.2,
  };
  const wobble: PartSpec = {
    kind: "bass",
    voice: "wobble",
    steps: "x-------x---x-x-x-----------o---",
    low: 26,
    gain: 0.3,
    duck: 0.5,
  };
  const sawChords: PartSpec = {
    kind: "chords",
    voice: "supersaw",
    steps: held(2),
    low: 60,
    gain: 0.32,
    duck: 0.75,
  };
  return {
    id: "skyline-drop" as BackingId,
    title: "Skyline Drop",
    genre: "melodic-dubstep",
    bpm: 140,
    meter: [4, 4],
    bars: 40,
    sections: [
      { label: "intro", startBar: 0, parts: [pad, arp] },
      { label: "build", startBar: 8, parts: [pad, arp, kickFour, sawStabs, roll, riser] },
      {
        label: "drop",
        startBar: 16,
        parts: [crash, kickHalf, snareHalf, hats, wobble, sawChords, arp],
      },
      { label: "outro", startBar: 32, parts: [crash, pad, arp] },
    ],
    hookBar: 16,
    seed: 1401,
    progression: [chord("D", "min"), chord("Bb", "maj"), chord("F", "maj"), chord("C", "maj")],
    barsPerChord: 2,
    swing: 0,
    pumpBeats: 2,
  } satisfies BackingSpec;
})();

const ember = (() => {
  const pad: PartSpec = { kind: "chords", voice: "pad", steps: held(2), low: 56, gain: 0.28 };
  const bells: PartSpec = {
    kind: "arp",
    voice: "bell",
    steps: "x..x..x...x..x..",
    low: 68,
    gain: 0.3,
  };
  const kickFour: PartSpec = { kind: "drum", voice: "kick", steps: "x...x...x...x...", gain: 0.45 };
  const kickHalf: PartSpec = {
    kind: "drum",
    voice: "kick",
    steps: "x.........x.....x.....x...x.....",
    gain: 0.5,
  };
  const snareHalf: PartSpec = {
    kind: "drum",
    voice: "snare",
    steps: "........x.......",
    gain: 0.6,
  };
  const hats: PartSpec = {
    kind: "drum",
    voice: "hat",
    steps: "x.x.x.x.x.x.xoxo",
    gain: 0.28,
    pan: -0.2,
  };
  const growl: PartSpec = {
    kind: "bass",
    voice: "growl",
    steps: "x---x---x-x-x---x---------x-x---",
    low: 29,
    gain: 0.32,
    duck: 0.5,
  };
  const sawChords: PartSpec = {
    kind: "chords",
    voice: "supersaw",
    steps: "x-------x-------x-------x-x-x---",
    low: 60,
    gain: 0.3,
    duck: 0.75,
  };
  const sawStabs: PartSpec = {
    kind: "chords",
    voice: "supersaw",
    steps: "x-..x-..x-..x-..",
    low: 60,
    gain: 0.35,
  };
  return {
    id: "ember-growl" as BackingId,
    title: "Ember Growl",
    genre: "melodic-dubstep",
    bpm: 150,
    meter: [4, 4],
    bars: 48,
    sections: [
      { label: "intro", startBar: 0, parts: [pad, bells] },
      { label: "build", startBar: 8, parts: [pad, bells, kickFour, sawStabs, roll, riser] },
      {
        label: "drop",
        startBar: 16,
        parts: [crash, kickHalf, snareHalf, hats, growl, sawChords],
      },
      { label: "breakdown", startBar: 32, parts: [crash, pad, bells] },
      { label: "outro", startBar: 40, parts: [pad] },
    ],
    hookBar: 16,
    seed: 1502,
    progression: [chord("F", "min"), chord("Db", "maj"), chord("Ab", "maj"), chord("Eb", "maj")],
    barsPerChord: 2,
    swing: 0,
    pumpBeats: 2,
  } satisfies BackingSpec;
})();

const nightShift = (() => {
  const bells: PartSpec = {
    kind: "arp",
    voice: "bell",
    steps: "x..x..x.x..x..x.",
    low: 72,
    gain: 0.28,
  };
  const pad: PartSpec = { kind: "chords", voice: "pad", steps: held(2), low: 51, gain: 0.22 };
  const kick: PartSpec = {
    kind: "drum",
    voice: "kick",
    steps: "x.....x...x.....x.......x.x.....",
    gain: 0.42,
  };
  const bass: PartSpec = {
    kind: "bass",
    voice: "bass808",
    steps: "x-----x---x-----x-------x-x-----",
    low: 26,
    gain: 0.28,
  };
  const clap: PartSpec = { kind: "drum", voice: "clap", steps: "........x.......", gain: 0.7 };
  const hats: PartSpec = { kind: "trapHats", gain: 0.3 };
  return {
    id: "night-shift" as BackingId,
    title: "Night Shift",
    genre: "trap",
    bpm: 140,
    meter: [4, 4],
    bars: 40,
    sections: [
      { label: "intro", startBar: 0, parts: [bells, pad] },
      { label: "hook", startBar: 4, parts: [crash, bells, pad, kick, bass, clap, hats] },
      { label: "verse", startBar: 12, parts: [pad, kick, bass, clap, hats] },
      { label: "hook", startBar: 28, parts: [crash, bells, pad, kick, bass, clap, hats] },
      { label: "outro", startBar: 36, parts: [bells, pad] },
    ],
    hookBar: 4,
    seed: 1403,
    progression: [chord("C", "min"), chord("Ab", "maj"), chord("F", "min"), chord("G", "maj")],
    barsPerChord: 2,
    swing: 0,
    pumpBeats: null,
  } satisfies BackingSpec;
})();

const rainyWindow = (() => {
  const vinyl: PartSpec = { kind: "span", voice: "vinyl", gain: 0.5 };
  const keys: PartSpec = {
    kind: "chords",
    voice: "epiano",
    steps: "x-----------o---",
    low: 55,
    gain: 0.3,
  };
  const bass: PartSpec = {
    kind: "bass",
    voice: "warmBass",
    steps: "x-----x-..x-----",
    low: 33,
    gain: 0.4,
  };
  const kick: PartSpec = {
    kind: "drum",
    voice: "kickSoft",
    steps: "x......x..x.....",
    gain: 0.5,
  };
  const snare: PartSpec = { kind: "drum", voice: "snare", steps: "....x.......x...", gain: 0.4 };
  const hat: PartSpec = {
    kind: "drum",
    voice: "hat",
    steps: "x.o.x.o.x.o.x.oo",
    gain: 0.25,
    pan: 0.25,
  };
  const lead: PartSpec = {
    kind: "arp",
    voice: "bell",
    steps: "x.....x.....x...",
    low: 72,
    gain: 0.18,
  };
  return {
    id: "rainy-window" as BackingId,
    title: "Rainy Window",
    genre: "lofi-hip-hop",
    bpm: 84,
    meter: [4, 4],
    bars: 24,
    sections: [
      { label: "intro", startBar: 0, parts: [vinyl, keys] },
      { label: "verse", startBar: 4, parts: [vinyl, keys, bass, kick, snare, hat] },
      { label: "hook", startBar: 12, parts: [vinyl, keys, bass, kick, snare, hat, lead] },
      { label: "outro", startBar: 20, parts: [vinyl, keys] },
    ],
    hookBar: 12,
    seed: 841,
    progression: [chord("F", "maj7"), chord("E", "min7"), chord("D", "min7"), chord("C", "maj7")],
    barsPerChord: 1,
    swing: 0.2,
    pumpBeats: null,
  } satisfies BackingSpec;
})();

const neonAvenue = (() => {
  const kick: PartSpec = { kind: "drum", voice: "kick", steps: "x...x...x...x...", gain: 0.5 };
  const clap: PartSpec = { kind: "drum", voice: "clap", steps: "....x.......x...", gain: 0.6 };
  const closedHats: PartSpec = {
    kind: "drum",
    voice: "hat",
    steps: "xoxoxoxoxoxoxoxo",
    gain: 0.18,
    pan: -0.2,
  };
  const openHat: PartSpec = {
    kind: "drum",
    voice: "openHat",
    steps: "..x...x...x...x.",
    gain: 0.25,
    pan: 0.2,
  };
  const bass: PartSpec = {
    kind: "bass",
    voice: "houseBass",
    steps: "..x...o...x...o.",
    low: 33,
    gain: 0.55,
    duck: 0.4,
  };
  const pad: PartSpec = {
    kind: "chords",
    voice: "pad",
    steps: held(1),
    low: 57,
    gain: 0.25,
    duck: 0.6,
  };
  const stabs: PartSpec = {
    kind: "chords",
    voice: "stab",
    steps: "x..x..x...x..x..",
    low: 60,
    gain: 0.4,
    duck: 0.3,
  };
  const arp: PartSpec = {
    kind: "arp",
    voice: "pluck",
    steps: "xxxxxxxxxxxxxxxx",
    low: 64,
    gain: 0.25,
  };
  return {
    id: "neon-avenue" as BackingId,
    title: "Neon Avenue",
    genre: "house-pop",
    bpm: 124,
    meter: [4, 4],
    bars: 40,
    sections: [
      { label: "intro", startBar: 0, parts: [kick, closedHats, pad] },
      { label: "verse", startBar: 8, parts: [kick, clap, closedHats, bass, pad] },
      { label: "build", startBar: 16, parts: [pad, arp, roll, riser] },
      {
        label: "hook",
        startBar: 20,
        parts: [crash, kick, clap, closedHats, openHat, bass, stabs, pad],
      },
      { label: "outro", startBar: 36, parts: [kick, closedHats, pad] },
    ],
    hookBar: 20,
    seed: 1241,
    progression: [chord("A", "min"), chord("F", "maj"), chord("C", "maj"), chord("G", "maj")],
    barsPerChord: 1,
    swing: 0,
    pumpBeats: 1,
  } satisfies BackingSpec;
})();

const porchLight = (() => {
  const picking: PartSpec = {
    kind: "arp",
    voice: "pluck",
    steps: "x.x.x.x.x.x.x.x.",
    low: 50,
    gain: 0.7,
  };
  const strum: PartSpec = {
    kind: "chords",
    voice: "pluck",
    steps: "x-----x---x-x---",
    low: 52,
    gain: 0.45,
    strumSec: 0.028,
  };
  const bass: PartSpec = {
    kind: "bass",
    voice: "warmBass",
    steps: "x-----------5---",
    low: 31,
    gain: 0.38,
  };
  const kick: PartSpec = { kind: "drum", voice: "kickSoft", steps: "x.......x.......", gain: 0.4 };
  const rim: PartSpec = { kind: "drum", voice: "rim", steps: "....x.......x...", gain: 0.3 };
  const shaker: PartSpec = {
    kind: "drum",
    voice: "shaker",
    steps: "..x...x...x...x.",
    gain: 0.25,
    pan: 0.3,
  };
  const pad: PartSpec = { kind: "chords", voice: "pad", steps: held(1), low: 55, gain: 0.25 };
  return {
    id: "porch-light" as BackingId,
    title: "Porch Light",
    genre: "acoustic-ballad",
    bpm: 72,
    meter: [4, 4],
    bars: 24,
    sections: [
      { label: "intro", startBar: 0, parts: [picking] },
      { label: "verse", startBar: 4, parts: [picking, bass] },
      { label: "chorus", startBar: 12, parts: [strum, bass, kick, rim, shaker, pad] },
      { label: "outro", startBar: 20, parts: [picking, pad] },
    ],
    hookBar: 12,
    seed: 721,
    progression: [chord("G", "maj"), chord("D", "maj"), chord("E", "min"), chord("C", "maj")],
    barsPerChord: 1,
    swing: 0,
    pumpBeats: null,
  } satisfies BackingSpec;
})();

export const BACKINGS: readonly CatalogBacking[] = [
  madeInApp(skyline, {
    genreLabel: "Melodic dubstep",
    moods: ["Euphoric", "Dreamy"],
    tags: ["half-time", "synth", "bass", "festival", "heavy drums"],
    key: "D minor",
    art: "skyline",
  }),
  madeInApp(ember, {
    genreLabel: "Melodic dubstep",
    moods: ["Intense", "Dark"],
    tags: ["half-time", "growl", "synth", "bass", "heavy drums"],
    key: "F minor",
    art: "ember",
  }),
  madeInApp(nightShift, {
    genreLabel: "Trap",
    moods: ["Dark", "Intense"],
    tags: ["808", "bass", "bells", "hi-hats", "rap"],
    key: "C minor",
    art: "night-shift",
  }),
  madeInApp(rainyWindow, {
    genreLabel: "Lo-fi hip hop",
    moods: ["Mellow", "Dreamy"],
    tags: ["lofi", "hiphop", "chill", "vinyl", "soft drums", "keys"],
    art: "rainy-window",
  }),
  madeInApp(neonAvenue, {
    genreLabel: "House pop",
    moods: ["Euphoric", "Bright"],
    tags: ["dance", "club", "four-on-the-floor", "bass", "synth"],
    key: "A minor",
    art: "neon-avenue",
  }),
  madeInApp(porchLight, {
    genreLabel: "Acoustic ballad",
    moods: ["Intimate", "Mellow"],
    tags: ["acoustic", "guitar", "fingerpicking", "soft drums", "singer-songwriter"],
    key: "G major",
    art: "porch-light",
  }),
];

interface CatalogFilter {
  genre: string | null;
  mood: string | null;
  description: string;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function filterBackings({ genre, mood, description }: CatalogFilter): CatalogBacking[] {
  const query = words(description);
  return BACKINGS.filter((backing) => {
    if (genre !== null && genre !== backing.genre) return false;
    if (mood !== null && !backing.moods.includes(mood)) return false;
    if (query.length === 0) return true;
    const tags = words([backing.genreLabel, ...backing.moods, ...backing.tags].join(" "));
    return query.every((word) => tags.some((tag) => tag.startsWith(word)));
  });
}
