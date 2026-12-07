import type { PriceSensitivity } from "@kiji-kinetics/kitchen-control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the price test of Costs & margins (Plan 109). Product names
 * are data. Money comes from the formatters of `@kiji-kinetics/ui/formatting`.
 */
export const COSTS_PRICE_TEST_MESSAGES = defineMessages({
  en: {
    label: "Price test",
    sensitivityLabel: "When the price rises, sales fall",
    sensitivity: {
      little: "A little",
      normal: "Normal",
      a_lot: "A lot",
    } satisfies Record<PriceSensitivity, string>,
    sensitivityCell: (product: string) =>
      `${product}: how much sales fall when the price rises`,
    chartLabel: (product: string) =>
      `${product}: the pieces sold a day and the profit a day at each price`,
    unitsTitle: "Sold a day",
    profitTitle: "Profit a day",
    now: (money: string) => `Now ${money}`,
    yourSales: "Your sales",
    band: "Where sales can land",
    testPrice: "Test price",
    soldPerDay: "Sold a day",
    marginPerPiece: "Margin a piece",
    profitPerDay: "Profit a day",
    baking: "Baking",
    nowValue: (value: string) => `now ${value}`,
    perDay: (money: string) => `${money} a day`,
    batches: (count: number) => `${count} ${count === 1 ? "batch" : "batches"}`,
    madeToOrder: "Made to order",
    advice: (best: string, low: string, high: string) =>
      low === high
        ? `The best price for profit is ${best}.`
        : `The best price for profit is ${best}. From ${low} to ${high} the profit stays within 2% of the best.`,
    putInPlan: (money: string) => `Put ${money} in the plan`,
    whatIf: "Your role can test a price. The price saves as what-if.",
    estimate: "Estimate",
    estimateNote:
      "Estimate: sales follow a straight line through the planned price and units, with the level that you choose.",
    noProduct: "Choose a product with a price and planned units.",
    table: "Best price of each product",
    product: "Product",
    priceNow: "Price now",
    bestPrice: "Best price",
    keep: (money: string) => `Keep ${money}`,
    sold: "Sold a day",
    soldRange: (from: string, to: string) => `${from} to ${to}`,
    salesFall: "Sales fall",
    profit: "Profit a day",
    basedOn: "Based on",
    noChange: "No change",
    total: (count: number) => `All ${count} at the best price`,
  },
  ja: {
    label: "価格テスト",
    sensitivityLabel: "値上げで売上が落ちる度合い",
    sensitivity: {
      little: "少し",
      normal: "普通",
      a_lot: "大きく",
    },
    sensitivityCell: (product) => `${product}: 値上げで売上が落ちる度合い`,
    chartLabel: (product) => `${product}: 価格ごとの1日の販売数と1日の利益`,
    unitsTitle: "1日の販売数",
    profitTitle: "1日の利益",
    now: (money) => `現在 ${money}`,
    yourSales: "実際の販売",
    band: "販売数の範囲",
    testPrice: "テスト価格",
    soldPerDay: "1日の販売数",
    marginPerPiece: "1個の利益",
    profitPerDay: "1日の利益",
    baking: "焼成",
    nowValue: (value) => `現在 ${value}`,
    perDay: (money) => `1日 ${money}`,
    batches: (count) => `${count}バッチ`,
    madeToOrder: "注文ごとに作る",
    advice: (best, low, high) =>
      low === high
        ? `利益が最も大きい価格は${best}です。`
        : `利益が最も大きい価格は${best}です。${low}から${high}までは、利益が最大の2%以内です。`,
    putInPlan: (money) => `${money}を計画に入れる`,
    whatIf: "この役割は価格をテストできます。価格は仮の値として残ります。",
    estimate: "推定",
    estimateNote:
      "推定: 販売数は、計画の価格と販売数を通る直線で、選んだ度合いに従います。",
    noProduct: "価格と計画の販売数がある商品を選んでください。",
    table: "各商品の最適な価格",
    product: "商品",
    priceNow: "現在の価格",
    bestPrice: "最適な価格",
    keep: (money) => `${money}のまま`,
    sold: "1日の販売数",
    soldRange: (from, to) => `${from} → ${to}`,
    salesFall: "売上の落ち方",
    profit: "1日の利益",
    basedOn: "根拠",
    noChange: "変更なし",
    total: (count) => `${count}品すべてを最適な価格にした場合`,
  },
});
