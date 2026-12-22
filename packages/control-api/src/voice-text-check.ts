/**
 * The text check of voice control (Plan 82C D1). A speech engine invents text
 * on room noise when its prompt holds the shop's vocabulary: subtitle credits
 * from its training data, the vocabulary read back as a list, a phrase
 * repeated until the audio ends, or "Thank you". The engine rule on each host
 * drops what the engine's own values can judge; this check drops the rest, for
 * every engine and host, and for English and Japanese at once. The Portal runs
 * it on each transcript, and the bench scores with it
 * (`scripts/shop-voice/portal-voice.mjs`), so no copy can drift.
 */

/** Lines that Whisper writes on room noise with high confidence (Plan 82 D11). */
const INVENTED_LINES = [
  "sous-titrage",
  "sous-titres",
  "amara.org",
  "subtitles by",
  "thank you for watching",
  "ご視聴ありがとうございました",
  "チャンネル登録",
  "字幕",
];
/** A text that is only one of these is no command: Whisper writes them on silence. */
const ONLY_THANKS = [
  "thank you",
  "ありがとうございました",
  "ありがとうございます",
];
const NOISE_PHRASE_WORDS = 4;
/** A person does not say a phrase five times. */
const NOISE_REPEATS = 5;
/** Japanese has no spaces, so its repeated piece is counted in characters: 2 to 12. */
const REPEATED_PIECE = new RegExp(`(.{2,12})\\1{${NOISE_REPEATS - 1},}`, "u");
/**
 * The end of a sentence: a Latin mark with space after it, or a Japanese mark
 * (with its closing bracket) and any space after it.
 */
const SENTENCE_END =
  /(?<=[.!?])\s+|(?<=[。！？][」』）]*)(?![。！？」』）])\s*/u;
const JAPANESE_SCRIPT = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u;

/** The text holds kana or kanji: it is Japanese speech, or a Japanese name. */
export function holdsJapaneseScript(text: string): boolean {
  return JAPANESE_SCRIPT.test(text);
}

/**
 * The transcript without its invented sentences, or "" when no word of it is
 * speech. `names` is the shop's vocabulary, as the engines read it.
 */
export function keptVoiceText(text: string, names: readonly string[]): string {
  const known = new Set(names.map((name) => name.trim().toLowerCase()));
  const kept = text
    .trim()
    .split(SENTENCE_END)
    .filter(
      (sentence) => sentence !== "" && !isInventedSentence(sentence, known),
    )
    // Japanese sentences stand with no space between them, as the engine wrote them.
    .reduce(
      (joined, sentence) =>
        joined === ""
          ? sentence
          : `${joined}${/[。！？][」』）]*$/u.test(joined) ? "" : " "}${sentence}`,
      "",
    )
    .trim();
  const spoken = plainWords(kept);
  return spoken.length === 0 ||
    ONLY_THANKS.includes(spoken) ||
    repeatsAPhrase(spoken)
    ? ""
    : kept;
}

/** Lower case, with no punctuation: the words that the Portal reads a command from. */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
}

/**
 * A subtitle credit, or the vocabulary read back: a list in which at least two
 * names, and at least half of the parts, are the shop's own names.
 */
function isInventedSentence(
  sentence: string,
  names: ReadonlySet<string>,
): boolean {
  const lower = sentence.toLowerCase();
  if (INVENTED_LINES.some((line) => lower.includes(line))) return true;
  const parts = lower
    .split(/[,、]/u)
    .map((part) => part.replace(/^[\s.!?。！？]+|[\s.!?。！？]+$/gu, ""))
    .filter((part) => part.length > 0);
  const named = parts.filter((part) => names.has(part)).length;
  return parts.length >= 2 && named >= 2 && named * 2 >= parts.length;
}

function repeatsAPhrase(spoken: string): boolean {
  if (holdsJapaneseScript(spoken) && !/\s/u.test(spoken))
    return REPEATED_PIECE.test(spoken);
  const all = spoken.split(/\s+/u);
  for (let size = 1; size <= NOISE_PHRASE_WORDS; size += 1) {
    let same = 0;
    for (let at = size; at < all.length; at += 1) {
      same = all[at] === all[at - size] ? same + 1 : 0;
      if (same >= size * (NOISE_REPEATS - 1)) return true;
    }
  }
  return false;
}
