import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKINGS } from "../src/audio/backings/catalog.ts";
import { barSeconds, renderBacking } from "../src/audio/backings/render.ts";
import { frameCount, peakAbs } from "../src/audio/pcm.ts";
import { encodeWav } from "../src/audio/wav.ts";

const outDir = process.argv[2] ?? "/tmp/dartfish-backings";
mkdirSync(outDir, { recursive: true });

for (const spec of BACKINGS) {
  const started = performance.now();
  const pcm = renderBacking(spec);
  const renderMs = performance.now() - started;
  const path = join(outDir, `${spec.id}.wav`);
  writeFileSync(path, encodeWav(pcm, { bitDepth: 16 }));
  let sumSquares = 0;
  for (const ch of pcm.channels) for (const s of ch) sumSquares += s * s;
  const rmsDb = 10 * Math.log10(sumSquares / (frameCount(pcm) * pcm.channels.length));
  const seconds = frameCount(pcm) / pcm.sampleRate;
  console.log(
    [
      path,
      `${seconds.toFixed(2)}s`,
      `hook@${(spec.hookBar * barSeconds(spec)).toFixed(1)}s`,
      `render ${renderMs.toFixed(0)}ms`,
      `peak ${peakAbs(pcm).toFixed(3)}`,
      `rms ${rmsDb.toFixed(1)}dBFS`,
    ].join("  "),
  );
}
