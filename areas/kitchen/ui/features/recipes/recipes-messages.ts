import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Recipes page and the recipe sheet (Plan 101). Recipe,
 * item and product names are data. A unit name comes from
 * `COST_UNIT_NAMES` of Costs.
 */

export const RECIPES_MESSAGES = defineMessages({
  en: {
    loading: "Loading recipes",
    leaveRecipe: "Leave this recipe?",
    unavailable: "Recipes are unavailable. Try again.",
    title: "Recipes",
    search: "Search recipes",
    refresh: "Refresh",
    create: "Create recipe",
    saved: "Recipe saved.",
    none: "No recipes yet.",
    noMatch: "No recipes match your search.",
    madeToOrder: "Made to order",
    perBatch: (quantity: string, unit: string) =>
      `${quantity} ${unit} per batch`,
    ingredients: (count: number) =>
      `${count} ${count === 1 ? "ingredient" : "ingredients"}`,
    aBatch: (money: string) => `${money} a batch`,
    each: (money: string) => `${money} each`,
    usedIn: (recipe: string, more: number) =>
      more === 0 ? `in ${recipe}` : `in ${more + 1} recipes`,
    groupFinished: "Finished products",
    groupParts: "Parts of other recipes",
    ingredient: "Ingredient",
    openCosts: "Open the costs of this recipe",
    noPrice: "No price yet",
    unsaved: "Not saved",
    lifecycle: {
      draft: "Draft",
      active: "Active",
      retired: "Retired",
    } satisfies Record<RecipeRevision["lifecycle"]["state"], string>,
    sheet: {
      newRecipe: "New recipe",
      name: "Recipe name",
      output: "Output",
      addStock: "Add finished stock",
      outputItem: "Output item",
      chooseItem: "Choose an item",
      batchYield: (unit: string | null) =>
        `Batch yield (${unit ?? "select item"})`,
      linesOf: (name: string) => `Ingredients of ${name}`,
      quantity: "Quantity",
      unit: "Unit",
      cost: "Cost",
      ingredientNumber: (number: number) => `Ingredient ${number}`,
      chooseIngredient: "Choose an ingredient",
      quantityOf: (name: string) => `Quantity of ${name}`,
      unitOf: (name: string) => `Unit of ${name}`,
      costOf: (name: string) => `Cost of ${name}`,
      remove: (name: string) => `Remove ${name}`,
      add: "Add ingredient",
      oneBatch: "One batch",
      oneServing: "One serving",
      revision: (revision: number) => `Revision ${revision}`,
      revisionNext: (revision: number) =>
        `Revision ${revision} · Save makes revision ${revision + 1}`,
      notSavedYet: "Not saved yet",
      discard: "Discard",
      save: "Save changes",
      saving: "Saving…",
      retry: "Retry save",
      refused:
        "The recipe could not be saved. Press Refresh, then save again. Your changes remain here.",
      unknown:
        "The save result is unknown. Retry the same save to check its result.",
      newer:
        "This recipe has a newer revision. Save replaces it with your changes. Discard shows the newer revision.",
      savedWith: (problem: string) => `Recipe saved. ${problem}`,
      chooseActive: "Choose an active inventory item.",
      item: (name: string, unit: string, active: boolean) =>
        `${name} · ${unit}${active ? "" : " (inactive)"}`,
      ingredientItem: (name: string, active: boolean) =>
        `${name}${active ? "" : " (inactive)"}`,
      part: "Recipe",
      openRecipe: (name: string) => `Open the recipe ${name}`,
      partBatches: (count: string, one: boolean) =>
        `${count} ${one ? "batch" : "batches"} of its recipe`,
      madeHere: "Made by a recipe",
      otherItems: "Other items",
      usedIn: "Used in",
      usedInNote: (count: number): string =>
        count === 1
          ? "A change here changes the cost of that recipe."
          : "A change here changes the cost of those recipes.",
    },
  },
  ja: {
    loading: "レシピを読み込み中",
    leaveRecipe: "このレシピを離れますか？",
    unavailable: "レシピを表示できません。もう一度お試しください。",
    title: "レシピ",
    search: "レシピを検索",
    refresh: "更新",
    create: "レシピを作成",
    saved: "レシピを保存しました。",
    none: "レシピはまだありません。",
    noMatch: "検索に一致するレシピはありません。",
    madeToOrder: "注文ごとに作る",
    perBatch: (quantity, unit) => `1バッチ${quantity}${unit}`,
    ingredients: (count) => `材料${count}種`,
    aBatch: (money) => `1バッチ ${money}`,
    each: (money) => `1個 ${money}`,
    usedIn: (recipe, more) =>
      more === 0 ? `${recipe}で使用` : `${more + 1}件のレシピで使用`,
    groupFinished: "完成品",
    groupParts: "ほかのレシピで使う仕込み",
    ingredient: "材料",
    openCosts: "このレシピの原価を開く",
    noPrice: "価格が未設定",
    unsaved: "未保存",
    lifecycle: {
      draft: "下書き",
      active: "有効",
      retired: "終了",
    },
    sheet: {
      newRecipe: "新しいレシピ",
      name: "レシピ名",
      output: "出来上がり",
      addStock: "完成品を在庫に追加",
      outputItem: "出来上がりの在庫品目",
      chooseItem: "品目を選択",
      batchYield: (unit) => `1バッチの出来高（${unit ?? "品目を選択"}）`,
      linesOf: (name) => `${name}の材料`,
      quantity: "分量",
      unit: "単位",
      cost: "原価",
      ingredientNumber: (number) => `材料 ${number}`,
      chooseIngredient: "材料を選択",
      quantityOf: (name) => `${name}の分量`,
      unitOf: (name) => `${name}の単位`,
      costOf: (name) => `${name}の原価`,
      remove: (name) => `${name}を削除`,
      add: "材料を追加",
      oneBatch: "1バッチ",
      oneServing: "1杯・1個分",
      revision: (revision) => `第${revision}版`,
      revisionNext: (revision) =>
        `第${revision}版 · 保存すると第${revision + 1}版になります`,
      notSavedYet: "まだ保存していません",
      discard: "破棄",
      save: "変更を保存",
      saving: "保存中…",
      retry: "保存を再試行",
      refused:
        "レシピを保存できませんでした。「更新」を押してから、もう一度保存してください。変更はここに残っています。",
      unknown:
        "保存の結果が不明です。同じ保存をもう一度行うと、結果を確認できます。",
      newer:
        "このレシピには新しい版があります。保存すると、あなたの変更で置き換えます。破棄すると、新しい版を表示します。",
      savedWith: (problem) => `レシピを保存しました。${problem}`,
      chooseActive: "有効な在庫品目を選んでください。",
      item: (name, unit, active) =>
        `${name} · ${unit}${active ? "" : "（無効）"}`,
      ingredientItem: (name, active) => `${name}${active ? "" : "（無効）"}`,
      part: "レシピ",
      openRecipe: (name) => `レシピ「${name}」を開く`,
      partBatches: (count) => `このレシピ ${count} バッチ分`,
      madeHere: "レシピで作る品目",
      otherItems: "その他の品目",
      usedIn: "使用先",
      usedInNote: () => "ここを変えると、使用先のレシピの原価も変わります。",
    },
  },
});

export type RecipesText = (typeof RECIPES_MESSAGES)["en"];
