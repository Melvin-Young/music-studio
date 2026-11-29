import { describe, expect, it } from "vitest";
import { BACKINGS, filterBackings } from "./catalog.ts";
import { barSeconds } from "./render.ts";

const anySound = { genre: null, mood: null, description: "" };

describe("Sounds catalog", () => {
  it("preserves the six playable backings with distinct covers, marked hooks and provenance", () => {
    expect(BACKINGS.map(({ id }) => id)).toEqual([
      "skyline-drop",
      "ember-growl",
      "night-shift",
      "rainy-window",
      "neon-avenue",
      "porch-light",
    ]);
    expect(new Set(BACKINGS.map(({ art }) => art)).size).toBe(BACKINGS.length);
    for (const backing of BACKINGS) {
      expect(backing.durationSeconds).toBeCloseTo(barSeconds(backing) * backing.bars);
      expect(backing.sections.some(({ startBar }) => startBar === backing.hookBar)).toBe(true);
      expect(backing.source).toBe("Made in-app");
      expect(backing.licence).toBeTruthy();
    }
  });

  it("combines genre, mood and descriptive tags", () => {
    const matches = filterBackings({
      genre: "melodic-dubstep",
      mood: "Dark",
      description: "BASS, heavy dru",
    });
    expect(matches.map(({ id }) => id)).toEqual(["ember-growl"]);
    expect(
      filterBackings({ ...anySound, description: "dreamy, soft drums" }).map(({ id }) => id),
    ).toEqual(["rainy-window"]);
    expect(filterBackings({ ...anySound, description: "skyline" })).toEqual([]);
    expect(filterBackings({ ...anySound, genre: "trap", mood: "Mellow" })).toEqual([]);
    expect(filterBackings({ ...anySound, description: "  , " })).toEqual(BACKINGS);
  });
});
