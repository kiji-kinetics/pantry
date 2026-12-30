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
const ONLY_THANKS = [
  "thank you",
  "ありがとうございました",
  "ありがとうございます",
];
const NOISE_PHRASE_WORDS = 4;
const NOISE_REPEATS = 5;
const REPEATED_PIECE = new RegExp(`(.{2,12})\\1{${NOISE_REPEATS - 1},}`, "u");
const SENTENCE_END =
  /(?<=[.!?])\s+|(?<=[。！？][」』）]*)(?![。！？」』）])\s*/u;
const JAPANESE_SCRIPT = /[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Han}]/u;

export function holdsJapaneseScript(text: string): boolean {
  return JAPANESE_SCRIPT.test(text);
}

export function keptVoiceText(text: string, names: readonly string[]): string {
  const known = new Set(names.map((name) => name.trim().toLowerCase()));
  const kept = text
    .trim()
    .split(SENTENCE_END)
    .filter(
      (sentence) => sentence !== "" && !isInventedSentence(sentence, known),
    )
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

export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim();
}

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
