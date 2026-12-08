/** Offline, reproducible dictionary intersection; provenance and invocation in NOTICE.md. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dictionary } from "cmu-pronouncing-dictionary";

const source = readFileSync(process.argv[2] ?? "/usr/share/dict/web2", "utf8");
const hash = createHash("sha256").update(source).digest("hex");
const expected = "be41ad97963bf8dabedd5871d5d691596175269d540956b0f9965a885c2bbab9";
if (hash !== expected) throw new Error(`Unexpected Webster source: ${hash}`);
const roots = new Set(source.split(/\r?\n/).map((word) => word.toLowerCase()));

// Webster lists headwords, not every inflection. Only CMU-attested forms are emitted.
function attested(word) {
  if (roots.has(word)) return true;
  const stems = [];
  for (const suffix of ["s", "es", "ed", "ing", "er", "est", "ly", "ness"]) {
    if (!word.endsWith(suffix)) continue;
    const stem = word.slice(0, -suffix.length);
    if (stem.length < 3) continue;
    stems.push(stem, `${stem}e`);
    if (stem.endsWith("i")) stems.push(`${stem.slice(0, -1)}y`);
    if (stem.at(-1) === stem.at(-2)) stems.push(stem.slice(0, -1));
  }
  return stems.some((stem) => roots.has(stem));
}

const words = Object.keys(dictionary).filter((word) => /^[a-z]{2,}$/.test(word) && attested(word));
writeFileSync(new URL("real-words.txt", import.meta.url), `${words.sort().join("\n")}\n`);
console.info(`Wrote ${words.length} Webster-attested CMU spellings; source SHA-256 ${hash}`);
