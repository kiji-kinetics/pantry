import React from "react";
import {
  TEA_LATTE_SPECS,
  teaLatteRecipeInput,
  type TeaLatteVariety,
} from "@kiji-kinetics/production-simulation/recipes/bakery/tea-latte";
import {
  prepareTeaLatteRecipe,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { NumericRecipeAuthor, type AuthorText } from "./shared/recipe-form";

const MESSAGES = defineMessages({
  en: {
    matcha: {
      label: "Matcha latte recipe",
      heading: "Matcha latte: whisk to service",
      notes: [
        "Whisks 4 g ceremonial matcha with 60 ml 80 °C water and folds in steamed whole milk.",
        "Assumes bar durations on one barista with shared scale, whisk bowl, kettle, steam wand and bar sink.",
      ],
      legend: "Matcha latte settings",
      prepare: "Prepare matcha latte",
    } as AuthorText,
    houjicha: {
      label: "Houjicha latte recipe",
      heading: "Houjicha latte: whisk to service",
      notes: [
        "Whisks 5 g stone-milled houjicha with 60 ml 85 °C water and folds in steamed whole milk.",
        "Assumes bar durations on one barista with shared scale, whisk bowl, kettle, steam wand and bar sink.",
      ],
      legend: "Houjicha latte settings",
      prepare: "Prepare houjicha latte",
    } as AuthorText,
    orders: "Drink orders (1–12)",
    milkG: "Chilled whole milk per cup (g)",
    whiskSeconds: "Whisking duration (s)",
    preparing: "Preparing tea latte…",
  },
  ja: {
    matcha: {
      label: "抹茶ラテのレシピ",
      heading: "抹茶ラテ: 点ててから提供まで",
      notes: [
        "抹茶 4 g を 80 °C のお湯 60 ml で点て、スチームした牛乳を合わせます。",
        "1人のバリスタがはかり、茶碗、ケトル、スチームノズル、バーの洗い場を使う仮定の所要時間です。",
      ],
      legend: "抹茶ラテの設定",
      prepare: "抹茶ラテを準備",
    },
    houjicha: {
      label: "ほうじ茶ラテのレシピ",
      heading: "ほうじ茶ラテ: 点ててから提供まで",
      notes: [
        "ほうじ茶パウダー 5 g を 85 °C のお湯 60 ml で溶き、スチームした牛乳を合わせます。",
        "1人のバリスタがはかり、茶碗、ケトル、スチームノズル、バーの洗い場を使う仮定の所要時間です。",
      ],
      legend: "ほうじ茶ラテの設定",
      prepare: "ほうじ茶ラテを準備",
    },
    orders: "注文数（1〜12杯）",
    milkG: "1杯あたりの冷たい牛乳（g）",
    whiskSeconds: "点てる時間（秒）",
    preparing: "ラテを準備しています…",
  },
});

export function TeaLatteRecipeAuthor(
  props: Readonly<{
    variety: TeaLatteVariety;
    prepared(source: OvenRunSource): void;
  }>,
): React.ReactNode {
  const m = useMessages(MESSAGES);
  const spec = TEA_LATTE_SPECS[props.variety];
  return (
    <NumericRecipeAuthor<OvenRunSource>
      text={m[props.variety]}
      preparingNotice={m.preparing}
      fields={[
        { key: "orders", label: m.orders, min: 1, max: 12, step: 1, initial: 2 },
        {
          key: "milkG",
          label: m.milkG,
          min: 120,
          max: 260,
          step: 10,
          initial: spec.defaultMilkG,
        },
        {
          key: "whiskSeconds",
          label: m.whiskSeconds,
          min: 15,
          max: 90,
          step: 5,
          initial: spec.defaultWhiskSeconds,
        },
      ]}
      prepare={(values) => {
        const input = teaLatteRecipeInput(props.variety);
        input.orders = values.orders ?? input.orders;
        input.milkG = values.milkG ?? input.milkG;
        input.whiskSeconds = values.whiskSeconds ?? input.whiskSeconds;
        return prepareTeaLatteRecipe(input);
      }}
      prepared={props.prepared}
    />
  );
}
