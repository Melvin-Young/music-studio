/**
 * Fixed before changing the engine: ten songwriting themes, twenty familiar words each.
 * Hand-selected for ordinary English lyric vocabulary, not sampled from rhyme results or
 * claimed to be a statistically representative lyric corpus. Includes pronouns, short words,
 * inflections, and longer words to exercise weak forms and multisyllabic rhyme coverage.
 * Order is stable; the six requested inspection words are included in their relevant themes.
 */
export const SONG_WORDS = {
  people:
    "me you we they she he baby lover friend mother father sister brother child stranger angel darling honey woman man",
  feelings:
    "love hate hope fear joy sorrow lonely happy sad angry tender bitter sweet wild free brave broken jealous proud sorry",
  time: "night day morning evening midnight dawn sunset sunrise tomorrow yesterday forever always never moment minute hour summer winter autumn spring",
  nature:
    "fire water rain snow wind storm thunder lightning river ocean sea mountain valley forest tree flower rose moon sun star",
  places:
    "home house room door window street road town city country highway bridge station garden church school bedroom kitchen bar heaven",
  body: "heart soul mind head hand face eye hair skin bone blood breath voice smile tear kiss touch shoulder finger mouth",
  actions:
    "sing dance dream sleep wake run walk fly fall rise burn shine cry laugh whisper scream hold leave stay go",
  journeys:
    "lost found gone alone away together goodbye hello return escape wander travel train car plane wheel mile distance journey destination",
  music:
    "song melody harmony rhythm radio guitar piano drum bass beat sound silence echo chorus verse music singer stage spotlight microphone",
  images:
    "beautiful wonderful impossible unforgettable memory mystery desire passion devotion emotion reflection temptation freedom darkness golden silver velvet diamond shadow rainbow",
} as const;

export const songWords = Object.values(SONG_WORDS).flatMap((theme) => theme.split(" "));
