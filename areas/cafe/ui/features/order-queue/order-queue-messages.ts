import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The text of the order queue and the kitchen screen (Plan 101). Order codes,
 * product names and options are the shop's data.
 */
export const ORDER_QUEUE_MESSAGES = defineMessages({
  en: {
    kitchenScreen: "Kitchen screen",
    fullScreen: "Full screen",
    lateAfter: "Late after",
    readingOrders: "Reading the open orders…",
    ordersUnreadPage:
      "The open orders could not be read. This page tries again.",
    ordersUnreadScreen:
      "The open orders could not be read. This screen tries again.",
    noConnectionSince: (time: string) =>
      `No connection since ${time}. New orders do not show here.`,
    toPrepare: "To make",
    noOrderWaits: "No order waits.",
    readyToCollect: "Ready to collect",
    noOrderReady: "No order is ready.",
    soldOutToday: "Sold out today",
    markEndsAtMidnight: "A mark ends at midnight.",
    markSoldOut: "Mark sold out",
    noneInStock: "None in stock",
    backOnSale: "Put back on sale",
    didNotChange: (title: string) => `${title} did not change. Try again.`,
    /** Where each order was sold. */
    channels: {
      online: "QR order",
      counter: "Counter",
      marketplace: "Marketplace",
      agent: "Agent order",
    },
    start: "Start",
    started: "Started",
    time: {
      chosen: (time: string) => `For ${time}`,
      justNow: "Just now",
      minutes: (count: number) => `${count} min`,
      hours: (count: number) => `${count} h`,
      days: (count: number) => `${count} d`,
    },
    kitchen: {
      orders: "Orders",
      lateAfter: "An order is late after",
      minutes: (count: string) => `${count} minutes`,
      exit: "Exit",
      toMakeList: "Orders to make, the oldest first",
      handOverCode: (code: string) => `Hand over ${code}`,
      isReady: (code: string) => `${code} is ready`,
      handedOver: (code: string) => `${code} handed over`,
      undo: "Undo",
      toMake: (count: number) => `${count} to make`,
      noOpenOrders: "No open orders",
      readyCode: (code: string) => `Ready, ${code}`,
      late: (time: string) => `${time}, late`,
      newWithTime: (time: string) => `New. ${time}`,
      new: "New",
    },
    refusal: {
      notMoved: "This order did not move. Try again.",
      noConnection: "No connection. This order did not move.",
    },
  },
  ja: {
    kitchenScreen: "キッチン画面",
    fullScreen: "全画面",
    lateAfter: "遅れの基準",
    readingOrders: "未完了の注文を読み込み中…",
    ordersUnreadPage:
      "未完了の注文を読み込めませんでした。このページで自動的に再試行します。",
    ordersUnreadScreen:
      "未完了の注文を読み込めませんでした。この画面で自動的に再試行します。",
    noConnectionSince: (time) =>
      `${time}から接続がありません。新しい注文はここに表示されません。`,
    toPrepare: "準備待ち",
    noOrderWaits: "待っている注文はありません。",
    readyToCollect: "お渡し待ち",
    noOrderReady: "準備完了の注文はありません。",
    soldOutToday: "本日売り切れ",
    markEndsAtMidnight: "売り切れの表示は深夜0時に終わります。",
    markSoldOut: "売り切れにする",
    noneInStock: "在庫なし",
    backOnSale: "販売を再開",
    didNotChange: (title) =>
      `${title}を変更できませんでした。もう一度お試しください。`,
    channels: {
      online: "QR注文",
      counter: "店頭",
      marketplace: "モール",
      agent: "エージェント注文",
    },
    start: "開始",
    started: "開始済み",
    time: {
      chosen: (time) => `${time}受け取り`,
      justNow: "たった今",
      minutes: (count) => `${count}分`,
      hours: (count) => `${count}時間`,
      days: (count) => `${count}日`,
    },
    kitchen: {
      orders: "注文",
      lateAfter: "遅れとみなすまでの時間",
      minutes: (count) => `${count}分`,
      exit: "終了",
      toMakeList: "作る注文（古い順）",
      handOverCode: (code) => `${code}をお渡し`,
      isReady: (code) => `${code} 準備完了`,
      handedOver: (code) => `${code} お渡し済み`,
      undo: "元に戻す",
      toMake: (count) => `作る注文 ${count}件`,
      noOpenOrders: "未完了の注文はありません",
      readyCode: (code) => `${code}を準備完了にする`,
      late: (time) => `${time}・遅れ`,
      newWithTime: (time) => `新着。${time}`,
      new: "新着",
    },
    refusal: {
      notMoved: "この注文は動きませんでした。もう一度お試しください。",
      noConnection: "接続がありません。この注文は動きませんでした。",
    },
  },
});

export type OrderQueueMessages = (typeof ORDER_QUEUE_MESSAGES)["en"];

/** The messages for code outside a component: a refusal, a time label. */
export function orderQueueMessages(): OrderQueueMessages {
  return ORDER_QUEUE_MESSAGES[portalLanguage()];
}
