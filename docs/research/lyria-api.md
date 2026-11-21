# Lyria 3.5 full-song generation via the Gemini API — call contract

Research only. No API calls were made (no `GEMINI_API_KEY`, no spend). All facts below were read directly
from the cited docs on 2026-11-20/21. Anything not stated in a doc is marked **INFERRED** with its basis.

Sources read in full:
- https://aistudio.google.com/docs/music-generation (= https://ai.google.dev/gemini-api/docs/music-generation,
  same content — ai.google.dev redirects/mirrors aistudio.google.com docs)
- https://aistudio.google.com/docs/pricing (= https://ai.google.dev/gemini-api/docs/pricing)
- https://aistudio.google.com/docs/lyria-prompt-guide
- https://aistudio.google.com/docs/models/lyria-3.5
- https://aistudio.google.com/docs/interactions-overview
- https://aistudio.google.com/docs/background-execution
- https://aistudio.google.com/docs/get-started
- https://aistudio.google.com/docs/rate-limits
- https://aistudio.google.com/docs/api-errors
- https://aistudio.google.com/docs/safety-settings
- https://aistudio.google.com/api-reference/interactions-api (Interaction resource / response schema)
- https://aistudio.google.com/api-reference/interactions-api/create-interaction (request schema)

## 1. Model IDs, endpoint, auth

| Model | Model ID | Use | Duration | Output |
|---|---|---|---|---|
| Lyria 3.5 | `lyria-3.5` | Full-length songs, verse/chorus/bridge structure | "a couple of minutes", steerable via prompt | Audio (MP3 by default), Text (lyrics) |
| Lyria 3 Clip | `lyria-3-clip-preview` | Short clips/loops/previews | fixed 30s | MP3 |
| (legacy, listed on pricing page only) | `lyria-3-pro-preview` | legacy full-song | — | — |

For "a full song with supplied lyrics and vocals," use **`lyria-3.5`**.

- API surface: **Interactions API**, method `interactions.create`.
- REST method/URL, as shown in every Lyria code sample in `music-generation`:
  `POST https://generativelanguage.googleapis.com/v1beta/interactions`
  with header `Api-Revision: 2026-05-20`.
- The separate API reference page for the same method (`create-interaction`) documents it under
  `POST https://generativelanguage.googleapis.com/v1/interactions` (no `Api-Revision` header shown there).
  Both are documented; the `v1beta` + `Api-Revision` form is what the music-generation guide's own REST
  tabs use for Lyria specifically, so prefer that form when calling Lyria.
- Auth header: `x-goog-api-key: $GEMINI_API_KEY` (API key in a header, not a bearer token, not a query param).
- `Content-Type: application/json`.

Lyria 3.5 model card (`/docs/models/lyria-3.5`):
- Model code: `lyria-3.5`
- Inputs: Text and Image (no audio input modality is listed — see §8 for what this means for "supplied vocals")
- Output: Audio (MP3), Text (Lyrics)
- Input token limit: 131,072
- Not supported: code execution, context caching, file search, function calling, grounding, image generation,
  Live API, structured outputs, thinking, URL context, Batch API, Flex inference, Priority inference.
- Latest update: September 2026.

## 2. Request JSON shape

Minimal request:

```json
{
  "model": "lyria-3.5",
  "input": "A beautiful piano melody."
}
```

`input` (required) is one of: a plain `string`, a `Content` object, or an array of `Content` objects
(text/image blocks) — per the `create-interaction` reference. There is **no dedicated structured field**
for lyrics, genre, duration, or vocals. Everything — style/genre prompt, custom lyrics, section
structure, timing, instrumental-vs-vocal, language — is expressed as natural-language text inside `input`.

### How lyrics are passed (`/docs/music-generation#custom-lyrics`, verbatim pattern from docs)

Write the lyrics directly inside the prompt string, with a short direction line, then bracketed section
tags:

```json
{
  "model": "lyria-3.5",
  "input": "Create a dreamy indie pop song with the following lyrics:\n\n[Verse 1]\nWalking through the neon glow,\ncity lights reflect below,\nevery shadow tells a story,\nevery corner, fading glory.\n\n[Chorus]\nWe are the echoes in the night,\nburning brighter than the light,\nhold on tight, don't let me go,\nwe are the echoes down below.\n\n[Verse 2]\nFootsteps lost on empty streets,\nrhythms sync to heartbeats,\nwhispers carried by the breeze,\ndancing through the autumn leaves."
}
```

The `lyria-prompt-guide` additionally documents a `Lyrics:` header convention:

```
Lyrics:

[Intro]
Ooooh, yeah

[Verse 1]
Early morning rain on the window pane
...

[Chorus]
We keep moving on (moving on)
...
```

Structure/section tags recognized: `[Intro]`, `[Verse 1]`, `[Verse 2]`, `[Chorus]`, `[Bridge]`, `[Outro]`,
and chains like `[Intro] -> [Verse 1] -> [Chorus] -> ... -> [Outro]`. Parentheses mark backing
vocals/ad-libs/echoes, e.g. `(moving on)`.

### Timing control (`#timing`)

Timestamped sections instead of/with tags, to pin what happens when:

```
[0:00 - 0:10] Intro: Begin with a soft lo-fi beat and muffled vinyl crackle.
[0:10 - 0:30] Verse 1: Add a warm Fender Rhodes piano melody and gentle vocals singing about a rainy morning.
[0:30 - 0:50] Chorus: Full band with upbeat drums and soaring synth leads. The lyrics are hopeful and uplifting.
[0:50 - 1:00] Outro: Fade out with the piano melody alone.
```

### Duration

No numeric duration parameter exists for Lyria 3.5. Duration is only influenced by text, e.g.
`"create a 2-minute song"`, or by the span of the last timestamp bracket (e.g. ending at `[0:50 - 1:00]`).
Docs state only: "a couple of minutes (controllable using prompt)." Lyria 3 Clip is fixed at 30s with no
duration control at all.

### Vocals / instrumental toggle

- Default: Lyria 3.5 "generates vocal tracks with lyrics by default."
- Request an instrumental track in plain text: `"... Instrumental only, no vocals."` (shown with
  `lyria-3-clip-preview` in the docs, same technique applies — no separate flag exists).
- Vocal delivery/singer profile is prompted descriptively, e.g. `"Female Alto: Rich, warm, and husky lower
  range..."`, `"Weathered Rocker: Raspy, gritty timbre..."` (prompt-guide vocabulary, not an enum field).
- **Limitation, stated explicitly in docs**: "This includes prompts that request specific artist voices or
  the generation of copyrighted lyrics" — those trigger the safety filter and are blocked.

### Genre/style prompt

Free text; `lyria-prompt-guide` gives a curated keyword vocabulary (genres, instruments, moods) but these
are prompt vocabulary, not enum request fields.

### Languages

"Lyria 3.5 generates lyrics in the language of your prompt." Write the whole prompt (including the
lyrics) in the target language; no `language` parameter exists.

### Images as input (multimodal, up to 10)

```json
{
  "model": "lyria-3.5",
  "input": [
    {"type": "text", "text": "An atmospheric ambient track inspired by the mood and colors in this image."},
    {"type": "image", "mime_type": "image/jpeg", "data": "<base64>"}
  ]
}
```
Up to 10 images per request, alongside the text prompt, in the `input` array.

### Output format control

```json
{
  "model": "lyria-3.5",
  "input": "A beautiful piano melody.",
  "response_format": {"type": "audio"}
}
```
Default output is MP3. `response_format` is documented as type `AudioResponseFormat` (also
`ImageResponseFormat`/`TextResponseFormat`/`VideoResponseFormat` exist for other models) with fields:

| Field | Type | Notes |
|---|---|---|
| `type` | `"audio"` | required |
| `mime_type` | enum | `audio/mp3`, `audio/ogg_opus`, `audio/l16`, `audio/wav`, `audio/alaw`, `audio/mulaw` |
| `delivery` | enum | `inline` (default) or `uri` |
| `sample_rate` | integer | Hz |
| `bit_rate` | integer | bps, compressed formats only |

The music-generation guide's own Lyria example for WAV output uses only `{"response_format": {"type": "audio"}}`
in the JSON body (the CLI tab separately shows `--body '{"response_format":{"mime_type":"audio/wav"}}'`), so
in practice set both `type` and `mime_type` together: `{"type": "audio", "mime_type": "audio/wav"}`.

### Limits found in docs

- Input token limit: 131,072 tokens (model card) — this is the ceiling on the whole prompt including lyrics.
- No explicit lyric-line-count or duration-second limit is published; duration is prose-steered only.
- Lyria 3.5 supports Text and Image input only (no audio/document/video input modality is listed for this model).
- "Multi-turn editing: Music generation is a single-turn process. Iterative editing or refining a generated
  clip through multiple prompts is not supported in the current version of Lyria 3.5." So
  `previous_interaction_id` chaining (which exists generically on the Interactions API) is not a supported
  way to refine a Lyria song.
- "Determinism: Results may vary between calls, even with the same prompt." (no `seed` guarantee mentioned
  for Lyria specifically, even though `generation_config.seed` exists generically on the Interactions API.)

## 3. Synchronous vs. long-running / background

- Default behavior for `interactions.create` is **synchronous**: the HTTP response body IS the completed
  `Interaction` (status `completed`), as shown in every Lyria code sample (no polling step in any Lyria
  example).
- The Interactions API separately supports an async mode via `"background": true` in the request body
  (`/docs/background-execution`), but background execution is documented as supported for
  **standard Gemini chat/reasoning models and Managed Agents** (`gemini-4-carbon`, `gemini-4-argon`,
  `gemini-4-neon`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `antigravity-preview-09-2026`) — **Lyria is not
  listed** among the models background execution supports. Treat Lyria 3.5 calls as synchronous only;
  `background: true` for Lyria is **unconfirmed/unsupported by docs** (not stated either way, but
  omitted from the supported-model list).
- If background were used for a supported model, the polling shape is:
  - `GET https://generativelanguage.googleapis.com/v1/interactions/{id}` (or SDK `client.interactions.get(id=...)`)
  - Poll while `status == "in_progress"`; terminal states are `completed`, `failed`, `cancelled`,
    `incomplete`, `requires_action`, `requires_continuation`.
  - `background=True` requires `store=True` (default); `background=True` with `store=False` returns
    HTTP `400`.
- Data retention for stored interactions (`store=true`, the default): Paid tier 55 days (configurable to
  7/14/28/55 in AI Studio), Free tier 1 day.

## 4. Response shape

Top-level `Interaction` resource fields relevant here (from the `create-interaction`/`interactions-api`
reference and the worked example in `/docs/get-started`):

| Field | Type | Notes |
|---|---|---|
| `id` | string | interaction id |
| `status` | enum | `in_progress`, `requires_action`, `completed`, `failed`, `cancelled`, `incomplete`, `requires_continuation` |
| `created` / `updated` | string | ISO 8601 |
| `model` | string | echo of requested model |
| `steps` | array | chronological execution steps; `type: "model_output"` steps hold the generated content |
| `usage` | object | token/usage accounting |
| `object` | string | `"interaction"` |

Example generic response body (non-Lyria, but same resource shape, copied from `/docs/get-started`):

```json
{
  "id": "v1_ChdpQUFvYXI...",
  "status": "completed",
  "usage": {
    "total_tokens": 197,
    "total_input_tokens": 8,
    "total_output_tokens": 12
  },
  "created": "2026-06-09T12:01:25Z",
  "steps": [
    { "type": "thought", "signature": "EvEFCu4FAQw..." },
    {
      "type": "model_output",
      "content": [
        { "type": "text", "text": "AI learns patterns from data, then uses those patterns to make predictions or decisions on new data." }
      ]
    }
  ],
  "object": "interaction",
  "model": "gemini-4-hydrogen"
}
```

For Lyria, a `model_output` step's `content` array holds a mix of block types. Per `#parse-response`:
"Text content blocks contain the generated lyrics or a JSON description of the song structure. Content
blocks with `audio` type contain the base64 encoded audio data."

**INFERRED** composed example for a Lyria 3.5 call (shape is documented piecewise — the `Interaction`
envelope from `get-started`, the `steps[].content[]` mix from `music-generation#parse-response`, the
`AudioContent` fields from the API reference — but no single doc page shows a full Lyria response body
verbatim, so this composite is marked inferred):

```json
{
  "id": "v1_...",
  "status": "completed",
  "created": "2026-11-20T10:00:00Z",
  "model": "lyria-3.5",
  "steps": [
    {
      "type": "model_output",
      "content": [
        { "type": "text", "text": "[Verse 1]\nWalking through the neon glow...\n\n[Chorus]\nWe are the echoes in the night..." },
        {
          "type": "audio",
          "data": "BASE64_ENCODED_AUDIO",
          "mime_type": "audio/mp3",
          "sample_rate": 44100,
          "channels": 2
        }
      ]
    }
  ],
  "object": "interaction"
}
```

### `AudioContent` block schema (from API reference, `Resource:AudioContent`)

| Field | Type | Notes |
|---|---|---|
| `type` | `"audio"` | required |
| `data` | string | base64 audio bytes (inline delivery) |
| `uri` | string | present instead of `data` when `delivery: "uri"` was requested |
| `channels` | integer | e.g. 2 for stereo |
| `sample_rate` | integer | e.g. 44100 |
| `mime_type` | enum | `audio/wav`, `audio/mp3`, `audio/aiff`, `audio/aac`, `audio/ogg`, `audio/flac`, `audio/mpeg`, `audio/m4a`, `audio/l16`, `audio/opus`, `audio/alaw`, `audio/mulaw`, `audio/webm` |

So: **audio bytes live inline as base64** in `steps[].content[].data` by default (`"The response always
includes the generated lyrics and song structure alongside the audio"`); a file/`uri` delivery mode exists
only via explicit `response_format.delivery: "uri"` and is otherwise undocumented for Lyria specifically.

- Sample rate / format: "44.1 kHz high-fidelity stereo audio" stated for both Lyria models in
  `music-generation`; default container is MP3 unless `response_format` requests otherwise.
- Duration of the output is not a separate response field — it is implicit in the audio bytes; nothing in
  the docs names a `duration_seconds` response field for Lyria.
- SDK convenience accessors: `interaction.output_audio` (last audio block: `.data` base64, presumably
  `.mime_type`) and `interaction.output_text` (concatenated lyrics/structure text). Docs explicitly warn:
  "For complex, interleaved multimodal responses... convenience properties may not capture all parts. You
  must manually iterate over the steps instead."
- **SynthID watermark**: "All generated audio includes a SynthID audio watermark... imperceptible to the
  human ear and does not affect the listening experience." No corresponding response field is documented —
  it's embedded in the audio signal itself, not reported as metadata.
- **Returned text/lyrics**: yes — `output_text` / the `text`-type content blocks return "the generated
  lyrics and song structure," including when you supplied your own lyrics (confirm by listening/diffing,
  since the doc doesn't state whether it echoes your input lyrics verbatim or a rewritten/annotated version;
  not specified — **INFERRED gap**, not covered by docs).

## 5. Error shapes, safety blocks, rate limits

### Error envelope (`/docs/api-errors`)

```json
{
  "error": {
    "code": "invalid_request",
    "message": "The value 'invalid_tool_type_xyz' is not supported for 'type' at 'tools[0]'. Supported values: ..."
  }
}
```
Fields: `code` (snake_case machine-readable), `message` (human-readable). Delivered as HTTP status + this
body for standard requests; as an SSE `event_type: "error"` event for streaming requests.

Standard error codes relevant to a Lyria caller:

| `code` | HTTP | Meaning |
|---|---|---|
| `invalid_request` | 400 | malformed payload / bad params |
| `authentication` | 401 | missing/invalid/expired API key |
| `payment_required` | 402 | prepay credit depleted — don't retry until credits added |
| `permission_denied` | 403 | key lacks permission / project restricted |
| `not_found` / `model_not_found` | 404 | bad resource / bad model id |
| `rate_limit_exceeded` | 429 | per-minute/token limit — retry with backoff |
| `quota_exceeded` | 429 | daily quota — wait for reset or request increase |
| `api_error` | 500 | retry |
| `service_unavailable` | 503 | retry with backoff |
| `deadline_exceeded` | 504 | request exceeded deadline |

### Safety / content blocks (`/docs/safety-settings`, `/docs/api-errors`)

- If the prompt (including requested lyrics) is blocked: HTTP `400`, `error.code` one of `safety`,
  `jailbreak`, `prohibited_content`, `blocklist`, `recitation`, `language`, `spii`; the blocked content is
  never returned. Example:
  ```json
  { "error": { "code": "safety", "message": "Request blocked due to safety violations (harmful content). Please modify your input and retry." } }
  ```
- Music-generation-specific note: prompts requesting **specific artist voices** or **generation of
  copyrighted lyrics** are explicitly called out as things the safety filter blocks.
- Lyria has no documented `safety_settings` override behavior of its own; the generic Interactions API
  `safety_settings` array (per-category `type`/`threshold`) is documented for text models — whether it
  applies to Lyria is **not stated** (Lyria's own model card lists no safety-settings support row).
- For background interactions (not applicable to Lyria per §3), a block instead sets `status: "failed"`
  with the same `code`/`message` in an `errors` list.

### Rate limits (`/docs/rate-limits`)

- Rate limits are per-project, measured as RPM / TPM / RPD, and vary by model and usage tier (Free, Tier 1,
  2, 3). The rate-limits page's per-model tables **do not include a Lyria row** (only Gemini Omni Flash,
  Genie 4, Gemini Decision 1 are itemized); exact Lyria RPM/RPD numbers are **not published** on this page —
  check the live "View your active rate limits in AI Studio" link for the actual current number.
  Free tier does not support Lyria at all (pricing page shows "Not available" for Free tier on both Lyria
  models).
- Spend-based rate limit (applies regardless of model): rolling 10-minute window, Tier 1 $10, Tier 2/3
  $200; exceeding it returns `429 RESOURCE_EXHAUSTED`.

## 6. Price

From `/docs/pricing#lyria-3-5` (per-request, not per-token):

| Model | Free tier | Paid tier |
|---|---|---|
| Lyria 3.5 (Full Song) | Not available | **$0.08 per song** |
| Lyria 3 Clip Preview (30s) | Not available | $0.04 per song |
| Lyria 3 Pro Preview (Full Song, legacy) | Not available | $0.08 per song |

No free tier for any Lyria model; billing must be set up (Tier 1+) before Lyria can be called at all.

## 7. Minimal example request / response

Request (copied verbatim from `music-generation`'s REST tab, custom-lyrics section, with the model swapped
to the exact minimal form the guide uses):

```bash
curl -X POST "https://generativelanguage.googleapis.com/v1beta/interactions" \
  -H "x-goog-api-key: $GEMINI_API_KEY" \
  -H "Api-Revision: 2026-05-20" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "lyria-3.5",
    "input": "Create a dreamy indie pop song with the following lyrics:\n\n[Verse 1]\nWalking through the neon glow,\ncity lights reflect below,\nevery shadow tells a story,\nevery corner, fading glory.\n\n[Chorus]\nWe are the echoes in the night,\nburning brighter than the light,\nhold on tight, don'"'"'t let me go,\nwe are the echoes down below.\n\n[Verse 2]\nFootsteps lost on empty streets,\nrhythms sync to heartbeats,\nwhispers carried by the breeze,\ndancing through the autumn leaves.",
    "response_format": {"type": "audio", "mime_type": "audio/wav"}
  }'
```

Response: **INFERRED composite** (see §4 — no doc page shows one full Lyria response body verbatim; this
combines the documented `Interaction` envelope, the documented `steps[].content[]` text+audio mix, and the
documented `AudioContent` field set):

```json
{
  "id": "v1_INFERRED_ID",
  "status": "completed",
  "created": "2026-11-20T10:00:00Z",
  "model": "lyria-3.5",
  "object": "interaction",
  "steps": [
    {
      "type": "model_output",
      "content": [
        { "type": "text", "text": "[Verse 1]\nWalking through the neon glow,\n...\n\n[Chorus]\nWe are the echoes in the night,\n..." },
        {
          "type": "audio",
          "data": "BASE64_ENCODED_AUDIO",
          "mime_type": "audio/wav",
          "sample_rate": 44100,
          "channels": 2
        }
      ]
    }
  ]
}
```

## 8. Important gap for the "supplied vocals" requirement

Lyria 3.5's documented input modalities are **Text and Image only** — there is no documented way to upload
or reference an existing vocal/audio recording (no audio input content type, no voice-cloning/reference
parameter, no multi-turn audio editing: "Multi-turn editing... is not supported"). "Supplied vocals" can
only mean **supplied lyrics text that the model sings**, with vocal timbre/gender/style steered by prose
description (§2, "Vocal delivery and singer profiles"), not an actual voice recording fed in as an audio
file. Plan the adapter accordingly: the contract is lyrics-in → sung-audio-out, not audio-in → audio-out.

## What I did not verify

- No live call was made (per standing orders): the exact byte-for-byte Lyria response JSON, actual
  per-project Lyria RPM/RPD numbers, and whether `output_text` echoes supplied lyrics verbatim or rewrites
  them are unconfirmed by docs and would need a real (paid) call or AI Studio rate-limit dashboard to settle.
- `GET /docs/errors` returned HTTP 404 under that path; the correct, working URL is `/docs/api-errors`
  (used above).
