import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { Words } from "@kiji-kinetics/operations/operation";

export function bakeWords<
  Sentence extends Parameters<typeof BAKE_TEXTS.text>[0],
>(sentence: Sentence): Words {
  return { en: sentence, ja: BAKE_TEXTS.in("ja", sentence) };
}

export { moneyText } from "@kiji-kinetics/operations/card-text";

export function piecesText(pieces: number): Words {
  return { en: `${String(pieces)} pieces`, ja: `${String(pieces)}個` };
}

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
