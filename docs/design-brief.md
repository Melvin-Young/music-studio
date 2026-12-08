# Design brief: phone lyrics workspace

Evidence: `.audit/taste.jsonl` (round 1 on 2026-11-20, round 2 on 2026-11-29). Prototypes: `public/taste/direction.html?v=c`, `public/taste/r2.html?v=d|e`.

## The user's direct choices
- Never: brown, cream, beige, tan, terracotta, cyan, italics, or designs built from borders. Enforced by `scripts/check-palette.mjs` in `pnpm lint`.
- Full-bleed background imagery. Apple is the north star.
- Round 1: **C**, a full-screen stage image with lyrics shown karaoke-style (one bright focus line, the others dimmed), a rhyme rail, and big record and play buttons.
- Round 2: **D + E**, "Mix of these", in the user's words: "Toggle inline or full for the rhymes".
  - D: the focus line follows playback, Apple Music style.
  - E: rhymes in a spring bottom sheet.

## Locked (2026-11-29)
- **The Lyrics screen is locked** at commit `6d0bac3`: a stage image, karaoke focus, an inline/full rhyme toggle, a glass dock and a floating tab bar. Other tabs inherit its shell and materials. Change it only on the user's request.
- **The rhyme engine stays as is** (user, 2026-11-29). Rare names and slang in suggestions are accepted for now.

## Interpretation (assistant's reading, open to correction)

- Rhyme assist has two presentations with a user toggle: **inline** (D's horizontal rail above the controls) and **full** (E's sheet, with grouped perfect, slant and multisyllabic rhymes and more room). The last choice is remembered.
- While playing, the focus follows the playhead. While editing, the focus is the line being edited.
- F (dense, everything readable) was not chosen, so dimming the non-focus lines stays.

## Open questions
- Should the toggle live in the assist itself (a grabber or expand control) or in settings? Default assumption: in the assist, as an expand/collapse affordance.
- Light mode: all choices so far were dark, full-bleed imagery. Keep the neutral light theme for system light mode, or make the workspace always dark?
