# Stage 1 overnight plan: phone songwriter slice

Source: Creativity Biome development report (Stage 1, "Make a song from anything").
Operator decisions for this run: local git only (no remote, no PRs), Convex in anonymous local mode, procedurally generated owned backings, no paid API or GPU calls.

## Exit predicate

All of these pass on the final commit of `slop/phone-songwriter-stage1-roadmap`:

1. `pnpm typecheck`, `pnpm lint`, `pnpm test` exit 0.
2. `pnpm e2e` (Playwright, iPhone-sized viewport, Chromium with fake media) drives one session against a running local Convex backend:
   create project; type multi-line lyrics; lock a line; request rhymes for a word and insert one; undo it; import an audio file as a source; pick a procedural backing and audition it; place the imported audio as a take and set its offset and gain; export a WAV; reload the page and see the same project, lyric version, take, and backing restored.
   The exported WAV is parsed by the test: correct RIFF header, expected sample rate, duration within 1% of the backing length, non-silent, and the take is audible in its interval.
3. A generation job for "generated singing" can be submitted against a saved lyric version. Without `GEMINI_API_KEY` it ends in a visible `failed` state with reason `provider_unconfigured`. The Lyria adapter's request building and response parsing pass contract tests against a fixture derived from the published API docs. No live provider call is made.

Out of scope tonight (reported, not stubbed): LLM creative suggestions (hooks, continuation, synthesis), ACE GPU route, ASR transcription, native share extension.

## Status at end of the overnight run

All three predicate items pass on this branch: 145 unit tests and 5 Playwright specs, including recording over HTTPS on the tailnet (`docs/phone.md`).
Built beyond the predicate: design-review fixes, rhymes ranked by Google Books word frequency (attribution in `NOTICE.md`), and "Use these words" with per-line links back to the note.

Still missing from Stage 1, each blocked on a provider or hardware the run was not allowed to use:

- Live generated singing. The Lyria adapter is contract-tested against the docs, never called. Set `GEMINI_API_KEY` on the local Convex deployment (`pnpm exec convex env set GEMINI_API_KEY ...`) to try it; each song costs $0.08.
- Creative suggestions (hooks, continuations, organize/finish/redirect synthesis). Needs a generative model; none runs on this Mac.
- Transcription of recordings ("use the words" for audio) and "use this musical idea" (ACE GPU route).
- Real-phone check. Recording was tested with Chromium's fake microphone, not iPhone Safari. The six backings were checked by spectrogram and tests, not by ear.

## Domain model

Original material is immutable. Lyrics are versioned snapshots. Every derived artifact names the exact inputs it came from.

```ts
// Branded primitives (src/domain/ids.ts)
type ProjectId, SourceId, LyricVersionId, LineId, BackingId, TakeId, JobId  // branded strings
type SampleFrame = number & {__brand:'SampleFrame'}   // position in an original recording
type Tick = number & {__brand:'Tick'}                 // musical position, PPQ = 960
type Db = number & {__brand:'Db'}

// Lyrics (src/domain/lyrics.ts)
interface LyricLine { id: LineId; text: string; locked: boolean; sourceRefs: SourceRef[] }
interface LyricSection { id: string; label: string | null; lineIds: LineId[] }   // sections optional (label null = unsectioned)
interface LyricSnapshot { lines: Record<LineId, LyricLine>; order: LineId[] }    // order is the sheet
interface LyricVersion { id: LyricVersionId; parentId: LyricVersionId | null; snapshot: LyricSnapshot; reason: EditReason; createdAt: number }
type EditReason = {kind:'typing'} | {kind:'insert-suggestion', suggestionKind: string} | {kind:'reorder'} | {kind:'duplicate'} | {kind:'lock'} | {kind:'undo'} ...
// Edits are commands applied by a pure reducer. A command touching a locked line is rejected (Result type), never silently applied.
// History: versions form a tree; the project stores headVersionId. Undo moves head to parent; redo stack is client state.

// Sources (src/domain/sources.ts)
type Source =
  | { kind: 'text'; id: SourceId; text: string; createdAt: number }
  | { kind: 'audio'; id: SourceId; storageId: string; sampleRate: number; lengthFrames: SampleFrame; mimeType: string; createdAt: number }
type SourceRef = { sourceId: SourceId; range?: { start: SampleFrame; end: SampleFrame } | { startChar: number; endChar: number } }

// Backings (src/audio/backings/*)
interface BackingSpec { id: BackingId; title: string; genre: Genre; bpm: number; meter: [number, number]; bars: number;
                        sections: { label: string; startBar: number }[]; hookBar: number; seed: number }
// Rendered deterministically from spec by pure TS DSP (same spec -> byte-identical PCM).

// Mix (src/domain/mix.ts)
interface Take { id: TakeId; sourceId: SourceId; startTick: Tick; trimStart: SampleFrame; trimEnd: SampleFrame; gainDb: Db; muted: boolean }
interface Mix { backingId: BackingId | null; backingGainDb: Db; takes: Take[]; limiter: boolean }

// Generation jobs (src/domain/jobs.ts) - state machine, transitions are a table
type JobState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
type FailureReason = 'provider_unconfigured' | 'provider_error' | 'timeout' | 'lyric_mismatch_rejected'
interface GenerationJob { id; projectId; lyricVersionId; direction: string; provider: 'lyria-3.5'; state; attempts; failure?: {reason, detail}; resultStorageId?; createdAt; deadlineAt }
```

Rhythm math: ticks -> seconds uses bpm; frames -> seconds uses the source sample rate. Never store seconds as the canonical position.

## Layout

```
src/domain/      pure TS model + reducers (no React, no Convex)
src/prosody/     CMUdict-backed rhyme, syllable, stress engine (pure, data lazy-loaded)
src/audio/       pure TS DSP: backing synthesis, mixer, limiter, WAV encode/decode
src/ui/          React phone workspace
convex/          schema + functions; imports src/domain types and validators
e2e/             Playwright
```
