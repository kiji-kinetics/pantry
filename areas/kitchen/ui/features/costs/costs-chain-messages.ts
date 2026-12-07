import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the chain strip of Costs & margins (Plan 109): the four stages
 * from the ingredients to the profit, and the views of each stage. Money comes
 * from the formatters of `@kiji-kinetics/ui/formatting`.
 */
export const COSTS_CHAIN_MESSAGES = defineMessages({
  en: {
    label: "From ingredients to profit",
    stages: {
      ingredients: "1 · Ingredients",
      recipes: "2 · Recipes",
      prices: "3 · Prices",
      profit: "Profit",
    },
    perDay: (money: string) => `${money} a day`,
    perPiece: (money: string) => `${money} a piece`,
    items: (count: number) => `${count} ${count === 1 ? "item" : "items"}`,
    suppliers: (count: number) =>
      `${count} ${count === 1 ? "supplier" : "suppliers"}`,
    withoutPrice: (count: number) => `${count} without a price`,
    recipes: (count: number) =>
      `${count} ${count === 1 ? "recipe" : "recipes"}`,
    unsoldPerPiece: (money: string) => `${money} unsold a piece`,
    soldPerDay: (units: string) => `${units} sold a day`,
    margin: (pct: string) => `${pct}% margin`,
    overhead: (money: string) => `overhead ${money}`,
    views: "Views of this stage",
    view: {
      margins: "Margins",
      weekly: "7d",
      pricing: "Price test",
      actuals: "Actuals",
      forecast: "12w Cash",
      one: "One recipe",
      all: "All recipes",
    },
  },
  ja: {
    label: "材料から利益まで",
    stages: {
      ingredients: "1 · 材料",
      recipes: "2 · レシピ",
      prices: "3 · 価格",
      profit: "利益",
    },
    perDay: (money) => `1日 ${money}`,
    perPiece: (money) => `1個 ${money}`,
    items: (count) => `${count}品目`,
    suppliers: (count) => `仕入先${count}社`,
    withoutPrice: (count) => `${count}品目は価格なし`,
    recipes: (count) => `${count}件のレシピ`,
    unsoldPerPiece: (money) => `売れ残り 1個 ${money}`,
    soldPerDay: (units) => `1日 ${units}個販売`,
    margin: (pct) => `利益率 ${pct}%`,
    overhead: (money) => `固定費 ${money}`,
    views: "この段階の表示",
    view: {
      margins: "利益率",
      weekly: "7日",
      pricing: "価格テスト",
      actuals: "実績",
      forecast: "12週の資金",
      one: "1つのレシピ",
      all: "すべてのレシピ",
    },
  },
});
