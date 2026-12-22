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
    view: "What each recipe shows",
    viewCosts: "Costs",
    viewMethod: "With method",
    create: "Create recipe",
    saved: "Recipe saved.",
    none: "No recipes yet.",
    noMatch: "No recipes match your search.",
    madeToOrder: "Made to order",
    perBatch: (quantity: string, unit: string) =>
      `${quantity} ${unit} per batch`,
    ingredients: (count: number) =>
      `${count} ${count === 1 ? "ingredient" : "ingredients"}`,
    steps: (count: number) => `${count} ${count === 1 ? "step" : "steps"}`,
    aBatch: (money: string) => `${money} a batch`,
    each: (money: string) => `${money} each`,
    flavours: (count: number) =>
      `${count} ${count === 1 ? "flavour" : "flavours"}`,
    /** The name of the recipe of one flavour of a set. */
    flavourRecipeName: (set: string, flavour: string) => `${set} (${flavour})`,
    usedIn: (recipe: string, more: number) =>
      more === 0 ? `in ${recipe}` : `in ${more + 1} recipes`,
    groupFinished: "Finished products",
    groupParts: "Parts of other recipes",
    ingredient: "Ingredient",
    openCosts: "Open the costs of this recipe",
    openCard: "Open the recipe card",
    timeline: {
      title: "Timeline",
      note: "From the times of the steps, and of the parts.",
      minutes: (count: number) => `${count} min`,
      duration: (minutes: number) => {
        const hours = Math.floor(minutes / 60);
        const rest = minutes % 60;
        return hours === 0
          ? `${rest} min`
          : rest === 0
            ? `${hours} h`
            : `${hours} h ${rest} min`;
      },
      makeFirst: "Make first",
      byHand: (time: string) => `${time} by hand`,
      waiting: (time: string) => `${time} of waiting`,
      andWaiting: (time: string) => ` and ${time} of waiting.`,
      startFirst: (name: string, time: string) =>
        `Start ${name} first: it takes ${time}.`,
      openPart: (name: string) => `Open the recipe ${name}`,
      rowOf: (name: string, hands: string, waiting: string) =>
        `${name}: ${hands} by hand, ${waiting} of waiting`,
      keyHands: "Work by hand",
      keyWaiting: "No hands: rest, oven or chill",
    },
    card: {
      cardOf: (name: string) => `Recipe card of ${name}`,
      back: "Back to Recipes",
      print: "Print",
      edit: "Edit recipe",
      flavourChoice: "Flavour",
      /**
       * The size of the card, by what it counts: the pieces of a recipe that
       * makes stock, its weight or volume, the servings of a recipe that is
       * made to order, or the batches of a recipe with no yield.
       */
      size: {
        choice: "How much to make",
        field: {
          pieces: "Pieces to make",
          quantity: "Amount to make",
          servings: "Servings to make",
          batches: "Batches to make",
        },
        unit: { pieces: "pieces", servings: "servings", batches: "batches" },
        pieces: (count: string, one: boolean) =>
          `${count} ${one ? "piece" : "pieces"}`,
        servings: (count: string, one: boolean) =>
          `${count} ${one ? "serving" : "servings"}`,
        batches: (count: string, one: boolean) =>
          `${count} ${one ? "batch" : "batches"}`,
        less: (amount: string) => `${amount} less`,
        more: (amount: string) => `${amount} more`,
        oneBatch: (amount: string) => `1 batch · ${amount}`,
        thisBake: (amount: string) => `This bake · ${amount}`,
        forAmount: (amount: string) => `for ${amount}`,
      },
      makes: (quantity: string, unit: string) => `Makes ${quantity} ${unit}`,
      ingredients: "Ingredients",
      /** The step of a timer, in the names of its buttons. */
      timerOf: (number: number) => `step ${number}`,
      /** A timer in the strip of each page: the recipe and its step. */
      timerLabel: (recipe: string, number: number) =>
        `${recipe} · Step ${number}`,
      weightInAll: (weight: string) => `${weight} in all`,
      weighed: (done: number, all: number) => `${done} of ${all} weighed`,
    },
    noPrice: "No price yet",
    unsaved: "Not saved",
    // The other people on the page and their saves (Plan 111).
    room: {
      region: "People in the recipes",
      savedBy: (name: string, recipe: string) =>
        `${name} saved a new revision of ${recipe}.`,
      savedOne: (recipe: string) => `${recipe} has a new revision.`,
      savedMany: (count: number) =>
        count === 1
          ? "A recipe has a new revision."
          : `${count} recipes have a new revision.`,
      load: "Load it",
    },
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
      share: "Share of one batch",
      weight: "Weight",
      shareOf: (name: string) => `Share of ${name} in one batch`,
      weightShare: (percent: number) => `${percent}% of the weight`,
      costShare: (percent: number) => `${percent}% of the cost`,
      batchWeight: (weight: string) => `${weight} of ingredients`,
      costsMuch: (weight: number, cost: number) =>
        ` costs much for its weight: ${weight}% of the weight, ${cost}% of the cost.`,
      costsLittle: (weight: number, cost: number) =>
        ` costs little for its weight: ${weight}% of the weight, ${cost}% of the cost.`,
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
      method: "Method",
      addStep: "Add step",
      emptyStep: "Write this step",
      editStep: (number: number) => `Edit step ${number}`,
      stepText: (number: number) => `Text of step ${number}`,
      stepDetail: "Time or temperature",
      stepDetailOf: (number: number) => `Time or temperature of step ${number}`,
      nameIngredient: "Name an ingredient:",
      unknownIngredient: "Ingredient",
      moveStepUp: (number: number) => `Move step ${number} up`,
      moveStepDown: (number: number) => `Move step ${number} down`,
      removeStep: (number: number) => `Remove step ${number}`,
      stepDone: "Done",
      part: "Recipe",
      openRecipe: (name: string) => `Open the recipe ${name}`,
      partBatches: (count: string, one: boolean) =>
        `${count} ${one ? "batch" : "batches"}`,
      madeHere: "Made by a recipe",
      otherItems: "Other items",
      addFlavour: "Add flavour",
      flavourName: "Flavour",
      flavourNameOf: (name: string) => `Name of the flavour ${name}`,
      newFlavour: "New flavour",
      baseFlavour: "Base",
      removeFlavour: (name: string) =>
        `Take ${name} out of this recipe. It becomes a recipe of its own.`,
      outputItemOf: (name: string) => `Output item of ${name}`,
      quantityIn: (ingredient: string, flavour: string) =>
        `Quantity of ${ingredient} in ${flavour}`,
      sameAsBase: "The same as the base",
      notInFlavour: "Not in this flavour",
      keySame: "Grey: the same as the base",
      keyChanged: "Filled: changed for this flavour",
      keyAbsent: "– not in this flavour",
      eachOf: "Each",
      eachOfBatch: (count: string) => `Each · ${count} a batch`,
      flavourNeedsName: "Give each flavour a name, then save again.",
      allFlavours: "All flavours",
      flavourSteps: "A step with a flavour name is for that flavour only.",
      unknownFlavour: "Another flavour",
      stepFor: (number: number) => `Flavour of step ${number}`,
      stepMinutes: "Minutes",
      stepMinutesOf: (number: number) => `Minutes of step ${number}`,
      stepWaiting: "No hands",
      stepWaitingOf: (number: number) =>
        `Step ${number} needs no hands: a rest, an oven or a chill`,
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
    view: "レシピに表示する内容",
    viewCosts: "原価",
    viewMethod: "作り方も表示",
    create: "レシピを作成",
    saved: "レシピを保存しました。",
    none: "レシピはまだありません。",
    noMatch: "検索に一致するレシピはありません。",
    madeToOrder: "注文ごとに作る",
    perBatch: (quantity, unit) => `1バッチ${quantity}${unit}`,
    ingredients: (count) => `材料${count}種`,
    steps: (count) => `手順${count}件`,
    aBatch: (money) => `1バッチ ${money}`,
    each: (money) => `1個 ${money}`,
    flavours: (count) => `フレーバー${count}種`,
    flavourRecipeName: (set, flavour) => `${set}（${flavour}）`,
    usedIn: (recipe, more) =>
      more === 0 ? `${recipe}で使用` : `${more + 1}件のレシピで使用`,
    groupFinished: "完成品",
    groupParts: "ほかのレシピで使う仕込み",
    ingredient: "材料",
    openCosts: "このレシピの原価を開く",
    openCard: "レシピカードを開く",
    timeline: {
      title: "タイムライン",
      note: "手順と仕込みの時間から作成します。",
      minutes: (count) => `${count}分`,
      duration: (minutes) => {
        const hours = Math.floor(minutes / 60);
        const rest = minutes % 60;
        return hours === 0
          ? `${rest}分`
          : rest === 0
            ? `${hours}時間`
            : `${hours}時間${rest}分`;
      },
      makeFirst: "先に作る",
      byHand: (time) => `作業 ${time}`,
      waiting: (time) => `待ち時間 ${time}`,
      andWaiting: (time) => `、待ち時間 ${time}。`,
      startFirst: (name, time) => `最初に${name}を始めます（所要 ${time}）。`,
      openPart: (name) => `レシピ「${name}」を開く`,
      rowOf: (name, hands, waiting) =>
        `${name}：作業 ${hands}、待ち時間 ${waiting}`,
      keyHands: "手作業",
      keyWaiting: "手が空く時間：休ませる、焼く、冷やす",
    },
    card: {
      cardOf: (name) => `${name}のレシピカード`,
      back: "レシピに戻る",
      print: "印刷",
      edit: "レシピを編集",
      flavourChoice: "フレーバー",
      size: {
        choice: "作る量",
        field: {
          pieces: "作る個数",
          quantity: "作る量",
          servings: "作る数",
          batches: "バッチ数",
        },
        unit: { pieces: "個", servings: "杯・個", batches: "バッチ" },
        pieces: (count) => `${count}個`,
        servings: (count) => `${count}杯・${count}個`,
        batches: (count) => `${count}バッチ`,
        less: (amount) => `${amount}減らす`,
        more: (amount) => `${amount}増やす`,
        oneBatch: (amount) => `1バッチ（${amount}）`,
        thisBake: (amount) => `今回の焼成（${amount}）`,
        forAmount: (amount) => `${amount}分`,
      },
      makes: (quantity, unit) => `出来高 ${quantity}${unit}`,
      ingredients: "材料",
      timerOf: (number) => `手順${number}`,
      timerLabel: (recipe, number) => `${recipe}・手順${number}`,
      weightInAll: (weight) => `合計 ${weight}`,
      weighed: (done, all) => `${all}種のうち${done}種を計量済み`,
    },
    noPrice: "価格が未設定",
    unsaved: "未保存",
    room: {
      region: "レシピを開いている人",
      savedBy: (name, recipe) =>
        `${name}さんが「${recipe}」の新しい版を保存しました。`,
      savedOne: (recipe) => `「${recipe}」に新しい版があります。`,
      savedMany: (count) =>
        count === 1
          ? "レシピに新しい版があります。"
          : `${count}件のレシピに新しい版があります。`,
      load: "読み込む",
    },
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
      share: "1バッチに占める割合",
      weight: "重さ",
      shareOf: (name) => `1バッチに占める${name}の割合`,
      weightShare: (percent) => `重さの${percent}%`,
      costShare: (percent) => `原価の${percent}%`,
      batchWeight: (weight) => `材料 ${weight}`,
      costsMuch: (weight, cost) =>
        `は重さのわりに原価が高い材料です：重さの${weight}%、原価の${cost}%。`,
      costsLittle: (weight, cost) =>
        `は重さのわりに原価が低い材料です：重さの${weight}%、原価の${cost}%。`,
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
      method: "作り方",
      addStep: "手順を追加",
      emptyStep: "この手順を書く",
      editStep: (number) => `手順 ${number} を編集`,
      stepText: (number) => `手順 ${number} の内容`,
      stepDetail: "時間または温度",
      stepDetailOf: (number) => `手順 ${number} の時間または温度`,
      nameIngredient: "材料を入れる:",
      unknownIngredient: "材料",
      moveStepUp: (number) => `手順 ${number} を上へ`,
      moveStepDown: (number) => `手順 ${number} を下へ`,
      removeStep: (number) => `手順 ${number} を削除`,
      stepDone: "完了",
      part: "レシピ",
      openRecipe: (name) => `レシピ「${name}」を開く`,
      partBatches: (count) => `${count} バッチ分`,
      madeHere: "レシピで作る品目",
      otherItems: "その他の品目",
      addFlavour: "フレーバーを追加",
      flavourName: "フレーバー",
      flavourNameOf: (name) => `フレーバー「${name}」の名前`,
      newFlavour: "新しいフレーバー",
      baseFlavour: "基本",
      removeFlavour: (name) =>
        `「${name}」をこのレシピから外します。単独のレシピになります。`,
      outputItemOf: (name) => `${name}の出来上がりの在庫品目`,
      quantityIn: (ingredient, flavour) => `${flavour}の${ingredient}の分量`,
      sameAsBase: "基本と同じ",
      notInFlavour: "このフレーバーには入りません",
      keySame: "灰色：基本と同じ",
      keyChanged: "色付き：このフレーバーで変更",
      keyAbsent: "– このフレーバーには入りません",
      eachOf: "1個あたり",
      eachOfBatch: (count) => `1個あたり · 1バッチ${count}個`,
      flavourNeedsName:
        "各フレーバーに名前を付けてから、もう一度保存してください。",
      allFlavours: "すべてのフレーバー",
      flavourSteps:
        "フレーバー名の付いた手順は、そのフレーバーだけの手順です。",
      unknownFlavour: "ほかのフレーバー",
      stepFor: (number) => `手順 ${number} のフレーバー`,
      stepMinutes: "分",
      stepMinutesOf: (number) => `手順 ${number} の時間（分）`,
      stepWaiting: "手が空く",
      stepWaitingOf: (number) =>
        `手順 ${number} は手が空きます：休ませる、焼く、冷やす`,
      usedIn: "使用先",
      usedInNote: () => "ここを変えると、使用先のレシピの原価も変わります。",
    },
  },
});

export type RecipesText = (typeof RECIPES_MESSAGES)["en"];
