# Music Studio

A mobile-first songwriting studio built with React 19, Vite, TypeScript, Web Workers, and Convex. Designed around a five-tab phone workflow—**Lyrics**, **Sounds**, **Sing**, **Mix**, and **Sources**—with offline-tolerant state, CMUdict-based prosody and rhyme analysis, procedural backing tracks, and optional AI vocal rendering and lyric synthesis.

## Architecture

- **Lyrics & Prosody (`src/domain/`, `src/prosody/`, `src/workers/prosody.worker.ts`)** — Pure lyric domain model (line locks, undo history, source attribution) paired with an off-thread CMUdict rhyme, syllable, stress, and frequency-ranked suggestion engine.
- **Audio & Mixing (`src/audio/`, `src/ui/audio/`, `src/workers/audio.worker.ts`)** — Procedural backing catalog, PCM limiter/mixdown, WAV codec, vocal punch-in recording, and separate phone recording/playback audio session handling.
- **Backend & AI Providers (`convex/`, `src/providers/`)** — Convex schema and functions for projects, lyrics, sources, mix arrangements, and async render jobs, with optional Gemini (Lyria rendering + transcription) and OpenAI (lyric synthesis) integrations.
- **UI & Tests (`src/ui/`, `e2e/`)** — Mobile-first React UI tested with Vitest unit/Convex tests and hermetic Playwright E2E tests.

## Getting Started

Prerequisites: Node.js 22+ and `pnpm` (`corepack enable`).

```bash
pnpm install
```

### Run locally (frontend + anonymous local Convex backend)

```bash
pnpm convex:dev --start vite
```

`pnpm convex:dev` writes `VITE_CONVEX_URL` to `.env.local` automatically. See [`.env.example`](.env.example) for optional Convex backend API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`), which are set via `pnpm exec convex env set`.

### Open on a phone over HTTPS

Browsers require a secure origin for microphone recording. See [`docs/phone.md`](docs/phone.md) for Tailscale Serve HTTPS setup.

## Verification

```bash
pnpm typecheck   # TypeScript project build check
pnpm lint        # Palette guard + Biome check
pnpm build       # TypeScript + Vite production bundle
pnpm test        # Vitest unit & Convex tests
pnpm e2e         # Hermetic Playwright E2E suite (no external API keys required)
```

## Third-Party Notices

See [`NOTICE.md`](NOTICE.md) for bundled third-party lexicon and dictionary attributions.
