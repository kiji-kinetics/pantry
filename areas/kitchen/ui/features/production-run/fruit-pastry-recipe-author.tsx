import React from "react";
import {
  FRUIT_PASTRY_SPECS,
  fruitPastryRecipeInput,
  type FruitPastryType,
} from "@kiji-kinetics/production-simulation/recipes/bakery/fruit-pastry";
import {
  prepareFruitPastryRecipe,
  type OvenRunSource,
} from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { NumericRecipeAuthor, type AuthorText } from "./shared/recipe-form";

const MESSAGES = defineMessages({
  en: {
    apple: {
      label: "Apple pastry recipe",
      heading: "Apple pastry: puff bench to box",
      notes: [
        "Makes trays of twelve puff pastries with apple, vanilla, egg wash and honey-maple glaze (780 g flour, 620 g butter, 1,400 g apples per tray).",
        "Uses the prep bench, MBCO-4ME oven, cooling rack, packing table and tray wash with assumed step durations.",
      ],
      legend: "Apple pastry batch",
      prepare: "Prepare apple pastry",
    } as AuthorText,
    pear: {
      label: "Pear pastry recipe",
      heading: "Pear pastry: puff bench to box",
      notes: [
        "Makes trays of twelve puff pastries with poached pear and almond cream (780 g flour, 680 g butter, 1,350 g pears, 220 g almond flour per tray).",
        "Uses the prep bench, KPL9000S mixer, MBCO-4ME oven, cooling rack, packing table and tray wash with assumed step durations.",
      ],
      legend: "Pear pastry batch",
      prepare: "Prepare pear pastry",
    } as AuthorText,
    nectarine: {
      label: "Nectarine pastry recipe",
      heading: "Nectarine pastry: puff bench to box",
      notes: [
        "Makes trays of twelve puff pastries with nectarine, almond cream and apricot glaze (780 g flour, 640 g butter, 1,450 g nectarines, 180 g almond flour per tray).",
        "Uses the prep bench, KPL9000S mixer, MBCO-4ME oven, cooling rack, packing table and tray wash with assumed step durations.",
      ],
      legend: "Nectarine pastry batch",
      prepare: "Prepare nectarine pastry",
    } as AuthorText,
    trays: "Oven trays (12 pastries per tray, 1–4)",
    bakeMinutes: "Bake duration per tray (min)",
    coolMinutes: "Cooling rest duration (min)",
    preparing: "Preparing fruit pastry…",
  },
  ja: {
    apple: {
      label: "りんごのデニッシュのレシピ",
      heading: "りんごのデニッシュ: 仕込みから箱詰めまで",
      notes: [
        "1天板あたり12個のパイ生地に、りんごとバニラ、卵液、仕上げのグラサージュを合わせます（粉 780 g、バター 620 g、りんご 1,400 g）。",
        "作業台、MBCO-4ME オーブン、冷却ラック、包装台、天板の洗い場を仮定の所要時間で使います。",
      ],
      legend: "りんごのデニッシュのバッチ",
      prepare: "りんごのデニッシュを準備",
    },
    pear: {
      label: "洋梨のデニッシュのレシピ",
      heading: "洋梨のデニッシュ: 仕込みから箱詰めまで",
      notes: [
        "1天板あたり12個のパイ生地に、洋梨とアーモンドクリームを合わせます（粉 780 g、バター 680 g、洋梨 1,350 g、アーモンドパウダー 220 g）。",
        "作業台、KPL9000S ミキサー、MBCO-4ME オーブン、冷却ラック、包装台、天板の洗い場を仮定の所要時間で使います。",
      ],
      legend: "洋梨のデニッシュのバッチ",
      prepare: "洋梨のデニッシュを準備",
    },
    nectarine: {
      label: "ネクタリンのデニッシュのレシピ",
      heading: "ネクタリンのデニッシュ: 仕込みから箱詰めまで",
      notes: [
        "1天板あたり12個のパイ生地に、ネクタリン、アーモンドクリーム、あんずのナパージュを合わせます（粉 780 g、バター 640 g、ネクタリン 1,450 g、アーモンドパウダー 180 g）。",
        "作業台、KPL9000S ミキサー、MBCO-4ME オーブン、冷却ラック、包装台、天板の洗い場を仮定の所要時間で使います。",
      ],
      legend: "ネクタリンのデニッシュのバッチ",
      prepare: "ネクタリンのデニッシュを準備",
    },
    trays: "天板の枚数（1枚あたり12個、1〜4枚）",
    bakeMinutes: "焼成時間（分）",
    coolMinutes: "冷却時間（分）",
    preparing: "フルーツデニッシュを準備しています…",
  },
});

export function FruitPastryRecipeAuthor(
  props: Readonly<{
    fruit: FruitPastryType;
    prepared(source: OvenRunSource): void;
  }>,
): React.ReactNode {
  const m = useMessages(MESSAGES);
  const spec = FRUIT_PASTRY_SPECS[props.fruit];
  return (
    <NumericRecipeAuthor<OvenRunSource>
      text={m[props.fruit]}
      preparingNotice={m.preparing}
      fields={[
        { key: "trays", label: m.trays, min: 1, max: 4, step: 1, initial: 1 },
        {
          key: "bakeMinutes",
          label: m.bakeMinutes,
          min: 10,
          max: 40,
          step: 1,
          initial: Math.round(spec.defaultBakeSeconds / 60),
        },
        {
          key: "coolMinutes",
          label: m.coolMinutes,
          min: 5,
          max: 30,
          step: 1,
          initial: Math.round(spec.defaultCoolSeconds / 60),
        },
      ]}
      prepare={(values) => {
        const input = fruitPastryRecipeInput(props.fruit);
        input.trays = values.trays ?? input.trays;
        input.bakeSeconds = Math.round(
          (values.bakeMinutes ?? input.bakeSeconds / 60) * 60,
        );
        input.coolSeconds = Math.round(
          (values.coolMinutes ?? input.coolSeconds / 60) * 60,
        );
        return prepareFruitPastryRecipe(input);
      }}
      prepared={props.prepared}
    />
  );
}
