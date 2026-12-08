# Third-party data

## Word frequency rank (`src/prosody/data/word-rank.txt`)

Rhyme suggestions are ordered partly by how common each word is. That order comes from
"Lists of the most frequently used (top) English words" by David Atkinson (david47k),
https://github.com/david47k/top-english-wordlists, licensed under the
[Creative Commons Attribution 3.0 Unported License](https://creativecommons.org/licenses/by/3.0/).
The compilation is derived from the [Google Books Ngram](https://books.google.com/ngrams) English
data set version 20120701, years 1950 to 2012.

- Source file: `top_english_words_lower_50000.txt` at commit
  `eb091653ad2ee820334c45a3c83e4849a4e5190f`, downloaded from
  https://raw.githubusercontent.com/david47k/top-english-wordlists/master/top_english_words_lower_50000.txt
  (50,000 lines, SHA-256 `f9920c664b06b1ce3e94f2a355e11729774329f5838c623cc68e73ebaa374e1b`).
- Changes: kept only the lines matching `^[a-z']+$`, in their original order. That removes 803
  lines holding abbreviations, initials, digits, or other symbols (`p.`, `u.s.`, `e.g.`) and
  leaves 49,197 words (SHA-256
  `0baf1584ec7f8f5f701ed6ce58dd97855c1f8358a7f10c7c882375c7066a254b`).

## Suggestion vocabulary (`src/prosody/data/real-words.txt`)

This is a spelling attestation list, separate from the frequency list. It contains 55,050
CMUdict spellings attested by Webster's Second International headwords or regular inflections.
The local source was macOS `/usr/share/dict/web2` (235,976 lines), SHA-256
`be41ad97963bf8dabedd5871d5d691596175269d540956b0f9965a885c2bbab9`.
The accompanying Berkeley/FreeBSD `/usr/share/dict/README` attributes the list to James A.
Woods (jaw@riacs) and states: "The 1934 copyright has lapsed, according to the supplier."
This public-domain word list may be redistributed. No network retrieval was used.

Changes: lowercase headwords; keep alphabetic CMU spellings of at least two letters; admit
CMU-attested inflections of Webster headwords using the explicit suffix rules in
`src/prosody/data/build-vocabulary.mjs`; sort and deduplicate through CMU's unique keys.
The generated file's SHA-256 is
`d5900d8713dc42bb267d349402747748a8f2b9f1e01ac1dc5d10dd17e9072d5f`.
Rebuild offline from the same source using `node src/prosody/data/build-vocabulary.mjs`.
The script rejects a different source hash. Runtime uses the checked-in file, never the OS list.

The intersected pronunciation inventory is `cmu-pronouncing-dictionary` version 3.0.0,
https://github.com/words/cmu-pronouncing-dictionary, under the ISC license:

Copyright (c) 2015 Zeke Sikelianos <zeke@sikelianos.com>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Rhyme quality fixture and operational definition

`src/prosody/fixtures/song-words.ts` fixes 200 unique, familiar songwriting words in ten themes
of twenty words. It was authored before engine changes, with short/function-word queries,
inflections and multisyllabic words, including me, night, fire, heart, radio and morning.
It is a reproducible regression fixture, not a random sample or a human-rated benchmark.

A suggestion is **junk** when any of these deterministic conditions holds:

- It belongs to the explicit closed-class/function-word set in `vocabulary.ts`, including
  auxiliaries, pronouns, determiners, prepositions, conjunctions and listed grammatical
  adverbs/contractions. Ambiguous words such as "can" and "will" are excluded without POS context.
- It is one of the listed abbreviations/initialisms or foreign grammatical particles, or
  it has no attestation in the real-word list or the explicit authored creative supplement.
  CMUdict lowercases names and acronyms, so frequency or capitalization alone cannot decide this.
- Its group match has no support from a pair of pronunciations with at least one primary or
  secondary stress each. All-unstressed weak variants cannot supply or query a rhyme.
  Unstressed trailing syllables in a stressed word, as in "fire"/"higher", are retained;
  multisyllabic and assonance matching still intentionally compares vowel sequences.

The test independently checks phonetic support from raw CMU pronunciations. Each group's rate
is junk slots / actual returned slots among the top eight for all 200 queries; empty groups
contribute no slots. It separately requires zero junk first results in perfect/slant, and at
least 85% of baseline occupied slots in **each** group, preventing an empty-output pass.
These are exact results under the declared vocabulary policy, not a claim of human taste accuracy.
Webster is old; the authored supplement preserves selected contemporary slang and creative names
(including litty, gonna, London and Whitty), but cannot cover every legitimate modern word/name.
Missing vocabulary can be extended explicitly. Editor text, word analysis and line analysis are
never filtered; the public `Prosody.rhymes` and `RhymeResult` APIs are unchanged.

`fixtures/rhyme-baseline.json` preserves all 200 queries' original top-eight results at commit
`7acf7f8`. Reproduce it offline with `node src/prosody/fixtures/capture-baseline.mjs`; this reads
the original engine from Git into a temporary directory and leaves the checkout unchanged.
Run `pnpm exec vitest run src/prosody/rhyme-quality.test.ts --reporter=verbose --silent=false`
to recompute before/after rates and print all five groups for the six inspection words.
`fixtures/rhyme-quality-evidence.json` records the measured counts and those examples.
