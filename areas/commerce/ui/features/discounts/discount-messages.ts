import { defineMessages } from "@kiji-kinetics/std/language";

export const DISCOUNT_MESSAGES = defineMessages({
  en: {
    table: "Discounts",
    loading: "Loading the discounts",
    failed: "The discounts did not load.",
    add: "Add discount",
    none: "No discounts yet",
    noneDetail:
      "Add a code for your customers, or an offer that applies by itself.",
    column: {
      title: "Name",
      code: "Code",
      offer: "Offer",
      limits: "Limits",
      used: "Orders",
      state: "State",
      end: "Last day",
    },
    automatic: "Applies by itself",
    offer: {
      percent: (percent: number) => `${percent}% off`,
      amount: (amount: string) => `${amount} off`,
      free_shipping: "Free shipping in Japan",
    },
    someProducts: "Some products only",
    from: (amount: string) => `From ${amount}`,
    uses: (count: number) => `${count} ${count === 1 ? "use" : "uses"}`,
    once: "1 per customer",
    noLimits: "None",
    noEnd: "No end",
    state: {
      active: "Active",
      scheduled: "Not started",
      ended: "Ended",
      off: "Off",
    },
    turnOff: "Turn off",
    turnOffQuestion: (title: string) => `Turn off ${title}?`,
    turnOffDetail:
      "New checkouts will not get this discount. Orders that customers already placed keep it. You cannot turn it on again.",
    form: {
      title: "Name",
      titleHint: "Only your team sees the name.",
      method: "How customers get it",
      withCode: "With a code",
      byItself: "By itself",
      code: "Code",
      codeHint: "3 to 40 letters, digits, - or _. You cannot use a code again.",
      codeFieldOff: (shops: string) =>
        `Customers cannot enter this code yet. The checkout page of ${shops} has no field for a code.`,
      codeFieldTurnOn: (page: string) =>
        `Turn on the field in ${page} › Checkout`,
      offer: "Offer",
      percent: "Percent",
      amount: "Amount",
      freeShipping: "Free shipping",
      percentValue: "Percent off",
      amountValue: "Yen off",
      shippingNote:
        "For orders that ship inside Japan. Your shop pays the carrier.",
      minimum: "Minimum order in yen",
      usageLimit: "Uses in all",
      optional: "No limit",
      end: "Last day",
      noEnd: "No end",
      once: "One use for each customer",
      finalNote:
        "The discount starts at once. You cannot edit it later, but you can turn it off.",
    },
    failure: {
      discount_code_taken:
        "Another discount has this code, or had it before. Choose another code.",
      discount_invalid: "Check the fields: one of them has a wrong value.",
      discount_not_found: "This discount does not exist. Load the page again.",
      discount_changed:
        "Another person changed this discount. Load the page again.",
      other: "The change was not saved. Try again.",
    },
  },
  ja: {
    table: "割引",
    loading: "割引を読み込んでいます",
    failed: "割引を読み込めませんでした。",
    add: "割引を追加",
    none: "割引はまだありません",
    noneDetail:
      "お客様が入力するコードか、自動で適用される割引を追加してください。",
    column: {
      title: "名前",
      code: "コード",
      offer: "内容",
      limits: "条件",
      used: "注文数",
      state: "状態",
      end: "最終日",
    },
    automatic: "自動で適用",
    offer: {
      percent: (percent) => `${percent}%引き`,
      amount: (amount) => `${amount}引き`,
      free_shipping: "国内送料無料",
    },
    someProducts: "一部の商品のみ",
    from: (amount) => `${amount}以上`,
    uses: (count) => `合計${count}回まで`,
    once: "お一人様1回",
    noLimits: "なし",
    noEnd: "なし",
    state: {
      active: "有効",
      scheduled: "開始前",
      ended: "終了",
      off: "停止中",
    },
    turnOff: "停止",
    turnOffQuestion: (title) => `「${title}」を停止しますか？`,
    turnOffDetail:
      "これからの注文には適用されません。すでに受けた注文の割引はそのままです。もう一度有効にすることはできません。",
    form: {
      title: "名前",
      titleHint: "名前はスタッフだけに表示されます。",
      method: "適用の方法",
      withCode: "コードで適用",
      byItself: "自動で適用",
      code: "コード",
      codeHint:
        "半角英数字、-、_ で3〜40文字。一度使ったコードは再利用できません。",
      codeFieldOff: (shops) =>
        `${shops}のチェックアウトページに割引コードの入力欄がないため、お客様はまだこのコードを入力できません。`,
      codeFieldTurnOn: (page) =>
        `${page}の「チェックアウト」タブで入力欄をオンにする`,
      offer: "内容",
      percent: "割合",
      amount: "金額",
      freeShipping: "送料無料",
      percentValue: "割引率（%）",
      amountValue: "割引額（円）",
      shippingNote: "国内への配送が対象です。送料はお店の負担になります。",
      minimum: "最低注文金額（円）",
      usageLimit: "利用回数の合計",
      optional: "制限なし",
      end: "最終日",
      noEnd: "終了日なし",
      once: "お一人様1回まで",
      finalNote:
        "割引はすぐに始まります。後から編集はできませんが、停止はできます。",
    },
    failure: {
      discount_code_taken:
        "このコードは別の割引で使われているか、以前に使われました。別のコードにしてください。",
      discount_invalid: "入力内容を確認してください。正しくない値があります。",
      discount_not_found:
        "この割引は見つかりません。ページを読み込み直してください。",
      discount_changed:
        "ほかの人がこの割引を変更しました。ページを読み込み直してください。",
      other: "変更を保存できませんでした。もう一度お試しください。",
    },
  },
});

export type DiscountText = (typeof DISCOUNT_MESSAGES)["en"];
