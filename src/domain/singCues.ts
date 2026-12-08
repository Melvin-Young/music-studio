import type { LineId } from "./ids";
import { type TranscriptWord, tokens } from "./lyricMatch";
import type { LyricSnapshot } from "./lyrics";

export interface SingCue {
  lineId: LineId;
  start: number;
}

/** Match consecutive words to their line, including later returns to the chorus. */
export function singCues(
  snapshot: LyricSnapshot,
  transcript: readonly TranscriptWord[],
): SingCue[] {
  const lines = snapshot.order.map((id) => ({ id, words: tokens(snapshot.lines[id]?.text ?? "") }));
  const heard = transcript.flatMap((word) =>
    tokens(word.text).map((text) => ({ text, start: word.start })),
  );
  const cues: SingCue[] = [];
  let next = 0;
  for (let i = 0; i < heard.length; ) {
    let best = 0;
    let chosen = 0;
    for (let offset = 0; offset < lines.length; offset++) {
      const index = (next + offset) % lines.length;
      const line = lines[index];
      if (!line) continue;
      for (let k = 0; k < line.words.length; k++) {
        let length = 0;
        while (k + length < line.words.length && line.words[k + length] === heard[i + length]?.text)
          length++;
        if (length > best && (length >= 2 || line.words.length === 1)) {
          best = length;
          chosen = index;
        }
      }
    }
    const line = lines[chosen];
    const word = heard[i];
    if (best && line && word) {
      if (cues.at(-1)?.lineId !== line.id) cues.push({ lineId: line.id, start: word.start });
      next = (chosen + 1) % lines.length;
    }
    i += best || 1;
  }
  return cues;
}
