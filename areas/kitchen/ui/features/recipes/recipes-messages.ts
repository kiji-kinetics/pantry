import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Recipes page and the recipe editor (Plan 101). Recipe,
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
    edit: "Edit recipe",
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
    revision: "Revision",
    batch: "Batch",
    batchOf: (quantity: string, unit: string, item: string) =>
      `${quantity} ${unit} of ${item}`,
    ingredient: "Ingredient",
    quantityPerBatch: "Quantity a batch",
    openCosts: "Open the costs of this recipe",
    quantityColumn: "Quantity",
    costColumn: "Cost",
    batchTotal: "One batch",
    noPrice: "No price yet",
    quantity: (quantity: string, unit: string) => `${quantity} ${unit}`,
    lifecycle: {
      draft: "Draft",
      active: "Active",
      retired: "Retired",
    } satisfies Record<RecipeRevision["lifecycle"]["state"], string>,
    editor: {
      label: "Recipe editor",
      editName: (name: string) => `Edit ${name}`,
      intro:
        "Save a new revision. Existing menus and production requests keep their selected revision.",
      discard: "Discard unsaved recipe changes?",
      refused:
        "The recipe could not be saved. Return to the library and refresh before you retry. Your changes remain here.",
      unknown:
        "The save result is unknown. Retry the same save to check its result.",
      savedRefresh: "Recipe saved. Refresh the library to see it.",
      savedWith: (problem: string) => `Recipe saved. ${problem}`,
      chooseActive: "Choose an active inventory item.",
      ingredientNumber: (number: number) => `Ingredient ${number}`,
      chooseIngredient: "Choose an ingredient",
      quantityOf: (unit: string | null) =>
        `Quantity (${unit ?? "select ingredient"})`,
      removeNumber: (number: number) => `Remove ingredient ${number}`,
      remove: "Remove",
      name: "Recipe name",
      output: "Output",
      outputType: "Output type",
      addStock: "Add finished stock",
      outputItem: "Output inventory item",
      chooseItem: "Choose an item",
      batchYield: (unit: string | null) =>
        `Batch yield (${unit ?? "select item"})`,
      perBatch: "Ingredients per batch",
      baseUnit:
        "Use each inventory item's base unit. Each ingredient can appear once.",
      add: "Add ingredient",
      refresh: "Refresh library",
      saving: "Saving…",
      retry: "Retry save",
      save: "Save recipe",
      item: (name: string, unit: string, active: boolean) =>
        `${name} · ${unit}${active ? "" : " (inactive)"}`,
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
    edit: "レシピを編集",
    saved: "レシピを保存しました。",
    none: "レシピはまだありません。",
    noMatch: "検索に一致するレシピはありません。",
    madeToOrder: "注文ごとに作る",
    perBatch: (quantity, unit) => `1バッチ${quantity}${unit}`,
    ingredients: (count) => `材料${count}種`,
    aBatch: (money) => `1バッチ ${money}`,
    each: (money) => `1個 ${money}`,
    revision: "版",
    batch: "バッチ",
    batchOf: (quantity, unit, item) => `${item} ${quantity}${unit}`,
    ingredient: "材料",
    quantityPerBatch: "1バッチの分量",
    openCosts: "このレシピの原価を開く",
    quantityColumn: "分量",
    costColumn: "原価",
    batchTotal: "1バッチ",
    noPrice: "価格が未設定",
    quantity: (quantity, unit) => `${quantity}${unit}`,
    lifecycle: {
      draft: "下書き",
      active: "有効",
      retired: "終了",
    },
    editor: {
      label: "レシピの編集",
      editName: (name) => `${name}を編集`,
      intro:
        "新しい版として保存します。既存のメニューと製造依頼は、選んだ版をそのまま使います。",
      discard: "保存していないレシピの変更を破棄しますか?",
      refused:
        "レシピを保存できませんでした。一覧に戻って更新してから、もう一度お試しください。変更はこのページに残っています。",
      unknown:
        "保存の結果が不明です。同じ保存をもう一度行うと、結果を確認できます。",
      savedRefresh: "レシピを保存しました。一覧を更新すると表示されます。",
      savedWith: (problem) => `レシピを保存しました。${problem}`,
      chooseActive: "有効な在庫品目を選んでください。",
      ingredientNumber: (number) => `材料 ${number}`,
      chooseIngredient: "材料を選択",
      quantityOf: (unit) => `分量（${unit ?? "材料を選択"}）`,
      removeNumber: (number) => `材料 ${number} を削除`,
      remove: "削除",
      name: "レシピ名",
      output: "出来上がり",
      outputType: "出来上がりの種類",
      addStock: "完成品を在庫に追加",
      outputItem: "出来上がりの在庫品目",
      chooseItem: "品目を選択",
      batchYield: (unit) => `1バッチの出来高（${unit ?? "品目を選択"}）`,
      perBatch: "1バッチの材料",
      baseUnit: "各在庫品目の基本単位で入力します。同じ材料は1回だけ使えます。",
      add: "材料を追加",
      refresh: "一覧を更新",
      saving: "保存中…",
      retry: "保存を再試行",
      save: "レシピを保存",
      item: (name, unit, active) =>
        `${name} · ${unit}${active ? "" : "（無効）"}`,
    },
  },
});

export type RecipesText = (typeof RECIPES_MESSAGES)["en"];
