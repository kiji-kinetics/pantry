export function japaneseForm(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function isJapaneseQuestion(text: string): boolean {
  return (
    /\?$/u.test(text.normalize("NFKC").replace(/[\s。.]+$/u, "")) ||
    /か[なね]?$/u.test(japaneseForm(text))
  );
}

const STOP =
  /^(?:ストップ|(?:止|と|や)めて|キャンセル|中止)(?:して)?(?:ください|下さい|です)?$/u;
const STEER = /^(?:変更|代わりに|かわりに)/u;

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
const KANJI_TEN_THOUSAND = "万";
export const KANJI_NUMBER = `[${Object.keys(KANJI_DIGITS).join("")}${Object.keys(KANJI_UNITS).join("")}]+`;

export function kanjiNumber(text: string): number {
  const [high, low] = text.split(KANJI_TEN_THOUSAND);
  if (low !== undefined)
    return kanjiNumber(high || "一") * 10_000 + kanjiNumber(low);
  let total = 0;
  let digits = 0;
  for (const sign of text) {
    const unit = KANJI_UNITS[sign];
    if (unit === undefined) {
      digits = digits * 10 + (KANJI_DIGITS[sign] ?? Number(sign));
    } else {
      total += (digits === 0 ? 1 : digits) * unit;
      digits = 0;
    }
  }
  return total + digits;
}

export function withDigits(text: string): string {
  return [...text].map((sign) => KANJI_DIGITS[sign] ?? sign).join("");
}

export function withoutParticle(name: string): string {
  return name.trim().replace(/(?<=.)[をがはも]$/u, "");
}

export function japaneseNameKey(name: string): string {
  return japaneseForm(name)
    .replaceAll(" ", "")
    .replace(/[\u30a1-\u30f6]/gu, (sign) =>
      String.fromCodePoint((sign.codePointAt(0) ?? 0) - 0x60),
    );
}

export function japaneseNameKeys(spoken: string): readonly string[] {
  const keys = [spoken, withoutParticle(spoken)].map(japaneseNameKey);
  return keys.filter((key, index) => key !== "" && keys.indexOf(key) === index);
}
