const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/u;
const LATIN_WIDTH = 0.5;
const LINE_LOSS = 1.12;

export function textWidth(text: string, latin = LATIN_WIDTH): number {
  let width = 0;
  for (const letter of text) width += WIDE.test(letter) ? 1 : latin;
  return width;
}

export function longestWord(
  texts: readonly string[],
  latin = LATIN_WIDTH,
): number {
  return Math.max(
    0,
    ...texts
      .flatMap((text) => text.split(/\s+/u))
      .map((word) => textWidth(word, latin)),
  );
}

export function widthInLines(
  texts: readonly string[],
  lines: number,
  latin = LATIN_WIDTH,
): number {
  return Math.max(
    0,
    ...texts.map((text) => {
      const whole = textWidth(text, latin);
      const unbroken = text.split(/\s+/u).filter((word) => !WIDE.test(word));
      return lines === 1
        ? whole
        : Math.max(longestWord(unbroken, latin), (whole * LINE_LOSS) / lines);
    }),
  );
}
