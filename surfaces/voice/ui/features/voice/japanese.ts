/**
 * Japanese speech as a speech engine writes it (VOX-01, Japanese commands).
 * Whisper writes full-width and half-width signs, commas with and without a
 * space, a number as digits or as kanji, and a name in katakana or hiragana.
 * The readers of a command compare one form of the text, which this module
 * makes. It holds no browser code, so a bench can bundle it.
 */

/**
 * The text in one form: one width for letters and digits (NFKC), lower case,
 * and one space for each run of punctuation and spaces. Digits that the engine
 * wrote apart ("4, 8, 6") stay apart, so they make no number.
 */
export function japaneseForm(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** A sentence that ends with "か" or "?" asks the agent. It is never a command to run. */
export function isJapaneseQuestion(text: string): boolean {
  return (
    /\?$/u.test(text.normalize("NFKC").replace(/[\s。.]+$/u, "")) ||
    /か[なね]?$/u.test(japaneseForm(text))
  );
}

const STOP =
  /^(?:ストップ|(?:止|と|や)めて|キャンセル|中止)(?:して)?(?:ください|下さい|です)?$/u;
const STEER = /^(?:変更|代わりに|かわりに)/u;

/** The spoken form of the stop button or of the steer key, or null for other speech. */
export function japaneseVoiceWord(text: string): "stop" | "steer" | null {
  const spoken = japaneseForm(text).replaceAll(" ", "");
  if (STOP.test(spoken)) return "stop";
  return STEER.test(spoken) ? "steer" : null;
}

const KANJI_DIGITS: Readonly<Record<string, number>> = {
  〇: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};
const KANJI_UNITS: Readonly<Record<string, number>> = {
  十: 10,
  百: 100,
  千: 1000,
};
/** A number in kanji, as a pattern: "六", "十二", "四十八", "百二十". */
export const KANJI_NUMBER = `[${Object.keys(KANJI_DIGITS).join("")}${Object.keys(KANJI_UNITS).join("")}]+`;

/** The value of a number in kanji: "百二十" is 120, and "三六" is 36. */
export function kanjiNumber(text: string): number {
  let total = 0;
  let digits = 0;
  for (const sign of text) {
    const unit = KANJI_UNITS[sign];
    if (unit === undefined) {
      digits = digits * 10 + (KANJI_DIGITS[sign] ?? 0);
    } else {
      total += (digits === 0 ? 1 : digits) * unit;
      digits = 0;
    }
  }
  return total + digits;
}

/** A spoken name without the particle that ends it: "エスプレッソが" is "エスプレッソ". */
export function withoutParticle(name: string): string {
  return name.trim().replace(/(?<=.)[をがはも]$/u, "");
}

/**
 * A name as the matcher compares it: one width, katakana as hiragana, and no
 * space or punctuation. So "黒ゴマ" is "黒ごま". A name in another script
 * ("マッチャラテ" for "抹茶ラテ") stays another name.
 */
export function japaneseNameKey(name: string): string {
  return japaneseForm(name)
    .replaceAll(" ", "")
    .replace(/[\u30a1-\u30f6]/gu, (sign) =>
      String.fromCodePoint((sign.codePointAt(0) ?? 0) - 0x60),
    );
}

/**
 * The keys that a spoken name can mean, the closest first: the name as it was
 * spoken, then the name with no particle at its end. A real name can end with
 * such a sign, so the spoken form comes first.
 */
export function japaneseNameKeys(spoken: string): readonly string[] {
  const keys = [spoken, withoutParticle(spoken)].map(japaneseNameKey);
  return keys.filter((key, index) => key !== "" && keys.indexOf(key) === index);
}
