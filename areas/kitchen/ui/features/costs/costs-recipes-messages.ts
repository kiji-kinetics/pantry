import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Recipes stage of Costs & margins (Plan 109): one recipe
 * with the cost of each line, the levers of its margin, and all recipes as an
 * ingredient by product grid. Product and item names are data. Money comes
 * from the formatters of `@kiji-kinetics/ui/formatting`.
 */
export const COSTS_RECIPES_MESSAGES = defineMessages({
  en: {
    recipe: "Recipe",
    chooseRecipe: "Choose a product",
    noRecipe: "This product has no recipe yet.",
    noRecipeHint: "Add one in Kitchen › Recipes, then its lines show here.",
    none: "No products in this view",
    noneHint: "Change the category or the search.",
    facts: (yieldText: string, batches: string, sold: string) =>
      `${yieldText} a batch · ${batches} batches a day · ${sold} sold a day`,
    madeToOrder: (sold: string) => `Made to order · ${sold} sold a day`,
    testPrice: "Test a price",
    whereItGoes: (price: string) => `Where ${price} goes`,
    split: {
      ingredients: "Ingredients",
      packaging: "Packaging",
      unsold: "Unsold pieces",
      taxFees: "Tax and fees",
      margin: (pct: string) => `Margin, ${pct}%`,
      loss: (pct: string) => `Loss, ${pct}%`,
    },
    splitLabel: (parts: string) => `The price of one piece: ${parts}`,
    lines: "Recipe lines",
    cellBar: "The selected recipe cell",
    cellBarHint: (unit: string, pieces: string) =>
      `The quantity for one batch of ${pieces}, in ${unit}`,
    oneBatch: (pieces: string) => `One batch of ${pieces}`,
    onePiece: "One piece",
    column: {
      ingredient: "Ingredient",
      inBatch: "In a batch",
      price: "Price",
      costBatch: "Cost a batch",
      perPiece: "A piece",
    },
    inBatchCell: (item: string) => `${item} in one batch`,
    priceCell: (item: string) => `${item} price`,
    costBatchCell: (item: string) => `${item} cost of one batch`,
    perPieceCell: (item: string) => `${item} cost in one piece`,
    perUnit: (money: string, unit: string) => `${money} / ${unit}`,
    each: (money: string) => `${money} each`,
    noPrice: "No price",
    packaging: "Packaging, not in the recipe",
    source: {
      standing_pack: "Pack price",
      bulk_tier: "Bulk price",
      fifo_lot: "Lot price, FIFO",
      weighted_lot: "Lot price, average",
      recipe: "Cost from its recipe",
      unpriced: "No price yet",
    },
    levers: "What moves this margin most",
    leverNone: "No lever changes the profit of this product.",
    leverGain: (money: string) => `+${money} a day`,
    bakedLabel: (baked: number, sold: number, unsold: number) =>
      `${baked} pieces baked, ${sold} sold, ${unsold} unsold`,
    bakedNote: (baked: number, sold: number, unsold: number, money: string) =>
      `${baked} baked, ${sold} sold. The ${unsold} unsold ${unsold === 1 ? "piece costs" : "pieces cost"} ${money} on each piece sold.`,
    leverBatches: (to: number, from: number) =>
      `Bake ${to} ${to === 1 ? "batch" : "batches"}, not ${from}`,
    leverBatchesNote: (to: number, from: number) =>
      to === 0
        ? `No unsold pieces, not ${from}.`
        : `${to} unsold ${to === 1 ? "piece" : "pieces"}, not ${from}.`,
    leverSpoil: (from: string, to: string) =>
      `Unsold pieces ${from}% to ${to}%`,
    leverSpoilNote: "Bake closer to the sales, or sell the last pieces.",
    leverPrice: (from: string, to: string) => `Price ${from} to ${to}`,
    leverPriceNote: "At the same sales. The price test shows the sales change.",
    leverLess: (item: string, from: string, to: string) =>
      `${item} ${from} to ${to}`,
    leverLessNote: "10% less of the costliest line of the recipe.",
    leverCheaper: (item: string) => `${item} 10% cheaper`,
    leverCheaperNote: (count: number) =>
      `For all ${count} ${count === 1 ? "product" : "products"} that use it.`,
    leverCheaperShop: (money: string, count: number) =>
      `+${money} a day in all ${count} products that use it.`,
    tryLever: "Try",
    tryLeverLabel: (lever: string) => `Try: ${lever}`,
    tryHint: "Try writes the change into the draft. Save changes keeps it.",
    grid: "Ingredients by product",
    gridHint:
      "A row is an ingredient. A column is a recipe. A cell is the cost in one piece.",
    follow: "Follow",
    legendHeat: "A darker cell costs more in that piece",
    legendWarn: "Needs a look",
    legendOk: "A healthy margin",
    spend: "Spend a day",
    summary: {
      cost: "Cost of one piece",
      unsold: "Unsold pieces",
      taxFees: "Tax and fees",
      price: "Price",
      margin: "Margin",
      sold: "Sold a day",
      profit: "Profit a day",
    },
    marginValue: (money: string, pct: string) => `${money} · ${pct}%`,
  },
  ja: {
    recipe: "レシピ",
    chooseRecipe: "商品を選ぶ",
    noRecipe: "この商品にはまだレシピがありません。",
    noRecipeHint: "キッチン › レシピで追加すると、ここに行が表示されます。",
    none: "この表示に商品がありません",
    noneHint: "カテゴリーか検索を変えてください。",
    facts: (yieldText, batches, sold) =>
      `1回 ${yieldText} · 1日 ${batches}回 · 1日 ${sold}個販売`,
    madeToOrder: (sold) => `注文ごとに作る · 1日 ${sold}個販売`,
    testPrice: "価格をテスト",
    whereItGoes: (price) => `${price}の内訳`,
    split: {
      ingredients: "材料",
      packaging: "包装",
      unsold: "売れ残り",
      taxFees: "税と手数料",
      margin: (pct) => `利益 ${pct}%`,
      loss: (pct) => `損失 ${pct}%`,
    },
    splitLabel: (parts) => `1個の価格: ${parts}`,
    lines: "レシピの行",
    cellBar: "選択中のレシピのセル",
    cellBarHint: (unit, pieces) => `${pieces}個分の1回の量（${unit}）`,
    oneBatch: (pieces) => `1回分（${pieces}個）`,
    onePiece: "1個分",
    column: {
      ingredient: "材料",
      inBatch: "1回の量",
      price: "価格",
      costBatch: "1回の原価",
      perPiece: "1個あたり",
    },
    inBatchCell: (item) => `${item}の1回の量`,
    priceCell: (item) => `${item}の価格`,
    costBatchCell: (item) => `${item}の1回の原価`,
    perPieceCell: (item) => `${item}の1個あたりの原価`,
    perUnit: (money, unit) => `${money} / ${unit}`,
    each: (money) => `1個 ${money}`,
    noPrice: "価格なし",
    packaging: "包装、レシピの外",
    source: {
      standing_pack: "パック価格",
      bulk_tier: "まとめ買い価格",
      fifo_lot: "ロット価格、先入れ先出し",
      weighted_lot: "ロット価格、平均",
      recipe: "レシピからの原価",
      unpriced: "価格がまだありません",
    },
    levers: "この利益率を最も動かすもの",
    leverNone: "この商品の利益を変える項目はありません。",
    leverGain: (money) => `1日 +${money}`,
    bakedLabel: (baked, sold, unsold) =>
      `${baked}個焼いて${sold}個販売、売れ残り${unsold}個`,
    bakedNote: (baked, sold, unsold, money) =>
      `${baked}個焼いて${sold}個販売。売れ残り${unsold}個の原価は、売れた1個あたり${money}です。`,
    leverBatches: (to, from) => `${from}回ではなく${to}回焼く`,
    leverBatchesNote: (to, from) =>
      to === 0
        ? `売れ残りが${from}個からなくなります。`
        : `売れ残りが${from}個から${to}個になります。`,
    leverSpoil: (from, to) => `売れ残り ${from}% から ${to}%`,
    leverSpoilNote: "販売数に近い量を焼くか、最後の数個を売り切ります。",
    leverPrice: (from, to) => `価格 ${from} から ${to}`,
    leverPriceNote: "販売数は同じとします。販売数の変化は価格テストで見ます。",
    leverLess: (item, from, to) => `${item} ${from} から ${to}`,
    leverLessNote: "レシピで最も原価の高い行を10%減らします。",
    leverCheaper: (item) => `${item}を10%安く`,
    leverCheaperNote: (count) => `この材料を使う${count}品すべてに効きます。`,
    leverCheaperShop: (money, count) =>
      `この材料を使う${count}品の合計で1日 +${money}。`,
    tryLever: "試す",
    tryLeverLabel: (lever) => `試す: ${lever}`,
    tryHint: "試すと下書きに変更が入ります。変更を保存で確定します。",
    grid: "商品ごとの材料",
    gridHint: "行は材料、列はレシピ、セルは1個に使う原価です。",
    follow: "列を追う",
    legendHeat: "濃いセルほど、その1個での原価が高い",
    legendWarn: "確認が必要",
    legendOk: "十分な利益",
    spend: "1日の支出",
    summary: {
      cost: "1個の原価",
      unsold: "売れ残り",
      taxFees: "税と手数料",
      price: "価格",
      margin: "利益",
      sold: "1日の販売数",
      profit: "1日の利益",
    },
    marginValue: (money, pct) => `${money} · ${pct}%`,
  },
});
