import type { PieType } from "@kiji-kinetics/production-simulation/recipes/bakery/pie-products";
import { defineMessages } from "@kiji-kinetics/std/language";

/**
 * The choices of the pastry bench form and its scenario tab, and the names
 * of the run's stages (Plan 101).
 */
export const PASTRY_BENCH_WORDS = defineMessages({
  en: {
    pieType: "Savoury pie variety",
    pieTypes: {
      "steak-and-pepper": "Steak & cracked black pepper pie",
      "beef-and-carotte": "Beef and carotte pie",
      "curry-chicken": "Curry chicken pie",
    } satisfies Record<PieType, string>,
    thicknesses: {
      "2.5": "2.5 mm delicate shortcrust shell",
      "3.0": "3.0 mm standard patisserie shell",
      "3.5": "3.5 mm deep-braise reinforced shell",
    },
    crimpForces: {
      "36": "36 N gentle fluted seal",
      "42": "42 N standard rim crimp",
      "52": "52 N high-compression steam lock",
    },
    faultChecks: {
      none: "Nominal floured marble bench (330 g base + 240 g puff lid)",
      "unfloured-bench":
        "Unfloured bench sticking fault + 14 g T55 flour recovery",
    },
  },
  ja: {
    pieType: "セイボリーパイの種類",
    pieTypes: {
      "steak-and-pepper": "ステーキと粗挽き黒こしょうのパイ",
      "beef-and-carotte": "ビーフ＆キャロットパイ",
      "curry-chicken": "カレーチキンパイ",
    } satisfies Record<PieType, string>,
    thicknesses: {
      "2.5": "2.5 mm の薄いショートクラスト",
      "3.0": "3.0 mm の標準のパティスリーの生地",
      "3.5": "3.5 mm の煮込み用の厚い生地",
    },
    crimpForces: {
      "36": "36 N でやさしく菊型に閉じる",
      "42": "42 N で標準の縁の圧着",
      "52": "52 N で強く押して蒸気を閉じ込める",
    },
    faultChecks: {
      none: "打ち粉をした通常の大理石の台（底 330 g + パイ生地のふた 240 g）",
      "unfloured-bench": "打ち粉なしで台に張り付く障害 + T55 粉 14 g で復旧",
    },
  },
});

type PastryBenchWords = (typeof PASTRY_BENCH_WORDS)["en"];
type Item = Readonly<{ value: string; label: string }>;

function items(labels: Readonly<Record<string, string>>): readonly Item[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

/** The four choices of a pastry bench recipe, in the Portal's language. */
export function pastryBenchItems(words: PastryBenchWords): Readonly<{
  pieTypes: readonly Item[];
  thicknesses: readonly Item[];
  crimpForces: readonly Item[];
  faultChecks: readonly Item[];
}> {
  return {
    pieTypes: items(words.pieTypes),
    thicknesses: items(words.thicknesses),
    crimpForces: items(words.crimpForces),
    faultChecks: items(words.faultChecks),
  };
}
