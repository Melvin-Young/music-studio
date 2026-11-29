import realWordText from "./data/real-words.txt?raw";

/**
 * Suggestion-only policy, never a validator for user text or pronunciation lookup.
 * Closed-class words include pronouns, determiners, conjunctions, prepositions, auxiliaries,
 * negation and their contractions. Ambiguous content/function words (like can and will) are
 * excluded as suggestions because this word-level engine has no part-of-speech context.
 */
export const FUNCTION_WORDS: ReadonlySet<string> = new Set(
  `a an the this that these those all any both each either every few many more most much
  neither no none other several some such another enough less least fewer little same own
  i me my mine myself you your yours yourself yourselves he him his himself she her hers
  herself it its itself we us our ours ourselves they them their theirs themselves one ones
  who whom whose which what whoever whomever whatever whichever
  am is are was were be been being have has had having do does did doing
  can could may might must shall should will would ought need dare
  and or but nor yet so for if because although though while whereas unless until since
  as than whether when whenever where wherever why how
  about above across after against along among around at before behind below beneath beside
  besides between beyond by despite down during except from in inside into near of off on
  onto out outside over past per re round through throughout till to toward towards under
  underneath unlike up upon via with within without
  not n't never ever always already also even just only still then there here thus hence
  therefore however indeed very too quite rather else once twice again together away
  thereof therein thereto thereby therefrom thereupon therewith thereafter thereabout
  hereby herein hereof hereto hereafter whereof wherein whereby whereupon wherever
  thence henceforth whence otherwise anyhow anyway somewhere anywhere everywhere elsewhere
  nobody somebody anybody everybody nothing something anything everything
  someone anyone everyone oneself thou thee thy thine ye tis twas
  i'm i've i'll i'd you're you've you'll you'd he's he'll he'd she's she'll she'd it's
  it'll it'd we're we've we'll we'd they're they've they'll they'd that's there's here's
  what's who's let's isn't aren't wasn't weren't hasn't haven't hadn't doesn't don't didn't
  can't couldn't won't wouldn't shouldn't mustn't needn't ain't 'cause`.split(/\s+/),
);

/** Lowercase CMUdict loses capitalization; dictionary membership alone is insufficient. */
export const ABBREVIATIONS: ReadonlySet<string> = new Set(
  `de la le el al et en mr mrs ms dr st jr sr co corp inc ltd llc plc assn dept est
  etc vs v viz aka asap am pm bc ad phd md ba ma bsc msc usa uk eu un nato nasa
  fbi cia irs ceo cfo cto tv dvd cd pc cpu gps dna rna hiv aids ibm bbc cnn nbc cbs
  abc ap afp reuter kpmg pih`.split(/\s+/),
);

/**
 * Small authored supplement for contemporary slang and creative proper names missing from
 * Webster. Each still needs a CMU pronunciation; additions are explicit, never inferred from
 * frequency or a name-like spelling. Not a complete modern lexicon; see NOTICE.md.
 */
export const CREATIVE_WORDS: ReadonlySet<string> = new Set(
  `litty gonna wanna gotta dunno kinda sorta outta yeah yep nope yo hey okay ok cool dude
  homie selfie internet online remix hiphop karaoke rockstar skateboard
  london brooklyn nashville harlem memphis chicago vegas tokyo romeo juliet maria elvis
  whitty`.split(/\s+/),
);

const realWords: ReadonlySet<string> = new Set(realWordText.trim().split("\n"));

export function isSuggestionWord(word: string): boolean {
  return (
    !FUNCTION_WORDS.has(word) &&
    !ABBREVIATIONS.has(word) &&
    (realWords.has(word) || CREATIVE_WORDS.has(word))
  );
}
