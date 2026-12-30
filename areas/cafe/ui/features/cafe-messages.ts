import { defineMessages } from "@kiji-kinetics/std/language";

export const CAFE_MESSAGES = defineMessages({
  en: {
    saving: "Saving…",
    saved: "Saved",
    ready: "Ready",
    handOver: "Hand over",
    total: "Total",
    sale: "Sale",
    payment: "Payment",
    printReceipt: "Print receipt",
    failureCode: (code: string) => `Code: ${code}.`,
    sharedMenu: {
      accessEnded: "Menu editing access ended.",
      roomFull: "This menu already has 20 connected sessions.",
      notSynced: "The shared menu could not be synchronized. Reload the page.",
    },
  },
  ja: {
    saving: "保存中…",
    saved: "保存済み",
    ready: "準備完了",
    handOver: "お渡し",
    total: "合計",
    sale: "会計",
    payment: "決済",
    printReceipt: "レシートを印刷",
    failureCode: (code) => `コード: ${code}。`,
    sharedMenu: {
      accessEnded: "メニューを編集する権限がなくなりました。",
      roomFull: "このメニューにはすでに20件のセッションが接続しています。",
      notSynced:
        "共有メニューを同期できませんでした。ページを再読み込みしてください。",
    },
  },
});

export type CafeMessages = (typeof CAFE_MESSAGES)["en"];
