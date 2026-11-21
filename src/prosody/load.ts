import type { CmuDict } from "./types.ts";

/** Imported dynamically so the 4.7 MB dictionary is its own chunk, fetched on first use. */
export async function loadCmuDict(): Promise<CmuDict> {
  const { dictionary } = await import("cmu-pronouncing-dictionary");
  return dictionary;
}
