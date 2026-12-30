import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Words } from "@kiji-kinetics/operations/operation";

/**
 * The texts that the Kitchen operations share (FND-12): a sentence of the
 * Bakes page in both languages, and an amount of money on a card.
 */

/** A sentence of the Bakes page: `BAKE_TEXTS` holds its Japanese (Plan 101). */
export function bakeWords<
  Sentence extends Parameters<typeof BAKE_TEXTS.text>[0],
>(sentence: Sentence): Words {
  return { en: sentence, ja: BAKE_TEXTS.in("ja", sentence) };
}

/** An amount of money on a card, the same text in each language. */
export function moneyText(amountMinor: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${String(amountMinor)} ${currency}`;
  }
}

export function piecesText(pieces: number): Words {
  return { en: `${String(pieces)} pieces`, ja: `${String(pieces)}個` };
}

/** The weekdays of a level: 0 is Sunday. */
const WEEKDAYS: readonly Words[] = [
  { en: "Sunday", ja: "日曜日" },
  { en: "Monday", ja: "月曜日" },
  { en: "Tuesday", ja: "火曜日" },
  { en: "Wednesday", ja: "水曜日" },
  { en: "Thursday", ja: "木曜日" },
  { en: "Friday", ja: "金曜日" },
  { en: "Saturday", ja: "土曜日" },
];

export function weekdayWords(weekday: number): Words {
  return WEEKDAYS[weekday] ?? { en: "Weekday", ja: "曜日" };
}
