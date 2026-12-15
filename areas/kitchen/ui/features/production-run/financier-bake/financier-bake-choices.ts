import { defineMessages } from "@kiji-kinetics/std/language";
import type {
  FinancierBakeCheck,
  FinancierBakeMode,
  FinancierMouldCount,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

/** The choices of a financier bake that the recipe form and the scenario form share. */
export const FINANCIER_BAKE_CHOICES = defineMessages({
  en: {
    modeLabel: "Maruzen MBCO-4ME bake mode",
    modes: {
      convection: "170 °C Convection (1450 RPM fan)",
      conventional: "180 °C Conventional (0 RPM fan)",
    },
    mouldLabel: "Matsunaga 8P moulds (one on each 400 × 300 mm tray)",
    moulds: [
      "1 × Matsunaga 8P (8 pcs · 200 g → 188 g · shelf 2)",
      "2 × Matsunaga 8P (16 pcs · 400 g → 376 g · shelves 1 and 3)",
      "3 × Matsunaga 8P (24 pcs · 600 g → 564 g · shelves 1 to 3)",
    ],
    checks: {
      none: "Normal bake & accepted inspection",
      underPreheated: "Delayed oven preheat (< 155 °C admission block)",
      overBaked: "Scorched crust inspection rejection (> 200 °C)",
    },
  },
  ja: {
    modeLabel: "Maruzen MBCO-4ME の焼成モード",
    modes: {
      convection: "170 °C コンベクション（ファン 1450 RPM）",
      conventional: "180 °C 通常加熱（ファン 0 RPM）",
    },
    mouldLabel: "Matsunaga 8P 型の数（400 × 300 mm の天板 1枚に型 1つ）",
    moulds: [
      "1 × Matsunaga 8P（8個 · 200 g → 188 g · 2段目）",
      "2 × Matsunaga 8P（16個 · 400 g → 376 g · 1段目と3段目）",
      "3 × Matsunaga 8P（24個 · 600 g → 564 g · 1〜3段目）",
    ],
    checks: {
      none: "通常の焼成と検査合格",
      underPreheated: "オーブンの予熱の遅れ（155 °C 未満で投入を止める）",
      overBaked: "焦げた焼き色で検査不合格（200 °C 超）",
    },
  },
});

type Choices = (typeof FINANCIER_BAKE_CHOICES)["en"];
type RecipeViewWords = (typeof RECIPE_VIEW_WORDS)["en"];

export function bakeModeItems(
  m: Choices,
): readonly Readonly<{ value: FinancierBakeMode; label: string }>[] {
  return [
    { value: "convection", label: m.modes.convection },
    { value: "conventional", label: m.modes.conventional },
  ];
}

export function mouldCountItems(
  m: Choices,
): readonly Readonly<{ value: string; label: string }>[] {
  return m.moulds.map((label, index) => ({ value: String(index + 1), label }));
}

export function mouldCountFrom(value: string): FinancierMouldCount {
  return value === "1" ? 1 : value === "2" ? 2 : 3;
}

export function bakeCheckItems(
  m: Choices,
  words: RecipeViewWords,
): readonly Readonly<{ value: FinancierBakeCheck; label: string }>[] {
  return [
    { value: "none", label: m.checks.none },
    { value: "carrier-handoff-recovery", label: words.carrierSlipRecovery },
    { value: "cell-2-restage-recovery", label: words.cellTwoRestage },
    { value: "under-preheated", label: m.checks.underPreheated },
    { value: "over-baked", label: m.checks.overBaked },
  ];
}
