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
