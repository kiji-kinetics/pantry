import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import type { OperationFact, Words } from "@kiji-kinetics/operations/operation";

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

export function productFact(
  name: string | null,
  before: string | null = null,
): OperationFact {
  return {
    label: { en: "Product", ja: "商品" },
    before,
    after: name,
    written: true,
  };
}

export function weekdayLevelFact(
  day: Readonly<{ weekday: number; firstDate: string }>,
  fromPieces: number,
  toPieces: number,
): OperationFact {
  const weekday = weekdayWords(day.weekday);
  return {
    label: {
      en: `${weekday.en} level from ${day.firstDate}`,
      ja: `${weekday.ja}の目安（${day.firstDate}から）`,
    },
    before: piecesText(fromPieces),
    after: piecesText(toPieces),
  };
}

export function dayLevelFacts(
  day: Readonly<{ weekday: number; firstDate: string; reasonText: string }>,
  fromPieces: number,
  toPieces: number,
): readonly OperationFact[] {
  return [
    weekdayLevelFact(day, fromPieces, toPieces),
    {
      label: { en: "Reason", ja: "理由" },
      before: null,
      after: day.reasonText,
      written: true,
    },
  ];
}
