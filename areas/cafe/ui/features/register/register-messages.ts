import type {
  CounterPrinterJob,
  CounterRegisterPaymentMethod,
} from "@kiji-kinetics/control-api";
import { counterPrinterJobMessage } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Register (Plan 101): the menu tiles, the basket, the cash
 * and terminal tenders, the sale in progress, the options drawer and the
 * receipt. Product names, section names and prices are the shop's data. The
 * words that the agent reads (the page view, a refused command) stay English.
 */
export const REGISTER_MESSAGES = defineMessages({
  en: {
    loading: "Loading counter register…",
    unavailable: "Register is unavailable",
    unavailableDetail:
      "Kiji Pantry could not load the published café menu and counter policy.",
    noMenu: "No published café menu",
    noMenuDetail:
      "Publish the café menu in Menu Designer before ringing up counter sales.",
    cafeMenu: "Café menu",
    /** The line above the menu: cash, the terminal and the queue. */
    facts: (cash: boolean, terminal: string, queue: number) =>
      `${cash ? "Cash ready" : "Cash off"} · ${terminal} · ${queue} in the order queue`,
    terminal: {
      none: "No terminal",
      notReady: "Terminal not ready",
      squareNotConnected: "Square not connected",
      paymentsNotLinked: "Card payments not linked",
      squareApp: "Square app ready",
      gmoStera: "GMO stera (LAN) ready",
      squareTerminal: "Square Terminal ready",
    },
    menuSections: "Menu sections",
    soldOut: "Sold out",
    /** Plan 106: the popover of a sold-out key. */
    sellOutAsks: {
      open: (title: string) =>
        `${title} is sold out. Record a customer who asks.`,
      title: (title: string) => `${title} · Sold out`,
      count: (asks: number | null) =>
        asks === null
          ? "Reading the asks of today…"
          : asks === 0
            ? "No customer asked today."
            : `${asks} ${asks === 1 ? "customer" : "customers"} asked today.`,
      customerAsked: "Customer asked",
      recorded: "Recorded.",
      undo: "Undo",
      onSale: "It is on sale again. Nothing was recorded.",
      failed: "The ask was not recorded. Try again.",
    },
    options: "Options",
    takeOne: (title: string, count: number) =>
      `Take one ${title} out, ${count} in the basket`,
    basketAndPayment: "Counter basket and payment",
    basket: "Basket",
    viewBasket: (count: number) =>
      `Basket · ${count} ${count === 1 ? "item" : "items"}`,
    clear: "Clear",
    noItems: "No items yet.",
    each: (price: string) => `${price} each`,
    subtotal: (count: number) =>
      `Subtotal · ${count} ${count === 1 ? "item" : "items"}`,
    tax: (rate: string, included: boolean) =>
      `Tax ${rate}${included ? ", included" : ""}`,
    cash: "Cash",
    exact: "Exact",
    cashReceived: "Cash received",
    cashReceivedOf: (total: string) => `Cash received (${total})`,
    changeDue: "Change due",
    recordingCash: "Recording cash…",
    completeCashSale: (total: string) => `Complete cash sale (${total})`,
    squareAppOnIpad: "Square app on this iPad",
    terminalTender: "Terminal",
    methods: {
      card: "Card",
      felica: "FeliCa",
      qr_code: "QR",
    } satisfies Record<CounterRegisterPaymentMethod, string>,
    /** The Square app offers e-money as a card tender in Japan, and PayPay for QR. */
    ipadMethods: { card: "Card or e-money", qr_code: "PayPay" },
    openingSquare: "Opening Square…",
    sendingToTerminal: "Sending to terminal…",
    openSquareApp: (method: string) => `Open Square app · ${method}`,
    chargeTerminal: (method: string) => `Charge terminal · ${method}`,
    noTender: "This counter has no way to take a payment.",
    turnOnInCounters: "Turn on cash or add a terminal in Counters & payments.",
    turnOn: "Turn on cash or add a terminal",
    lessThanBasket: "Cash received is less than the basket total.",
    lessThanSale: "Cash received is less than the sale total.",
    actionFailed: "The counter register action failed.",
    saleComplete: "Sale complete",
    paymentInProgress: "Payment in progress",
    pickupCode: "Pickup code",
    change: "Change",
    cashRefundOnly: " · Cash refund only",
    handingOver: "Handing over…",
    handOverNow: "Hand over now",
    handedOver: "Handed over to customer.",
    newSale: "New sale",
    queueAndNewSale: "Send to queue & new sale",
    cancelSale: "Cancel sale",
    sendingCancellation: "Sending…",
    cancellationWaits:
      "The cancellation waits for an owner or admin. The refund and the stock change after the approval.",
    openOrders: "Open Orders to approve it",
    saleCancelled: "This sale is cancelled.",
    checking: "Checking…",
    checkTerminal: "Check terminal",
    cancelling: "Cancelling…",
    cancelCollection: "Cancel collection",
    cashToSettle: "Cash received to settle sale",
    cashOrExact: "Cash received (leave empty for exact)",
    switchToCash: "Switch to cash",
    drawer: {
      customize: "Customize item",
      add: (quantity: number, total: string) => `Add ${quantity} · ${total}`,
      required: " (Required)",
      included: "Included",
      quantity: "Quantity",
    },
    stepper: {
      count: (of: string) => `Count of ${of}`,
      remove: (of: string) => `Remove ${of}`,
      decrease: (of: string) => `Decrease ${of}`,
      increase: (of: string) => `Increase ${of}`,
    },
    receipt: {
      printerOffline:
        "The receipt printer is offline. The browser prints the receipt.",
      unreachable:
        "Kiji Pantry could not reach the printer. You can print in the browser.",
      printing: "Printing…",
      printInBrowser: "Print in the browser",
      job: (job: CounterPrinterJob) => counterPrinterJobMessage(job),
    },
  },
  ja: {
    loading: "レジを読み込み中…",
    unavailable: "レジを表示できません",
    unavailableDetail:
      "Kiji Pantry で公開中のカフェメニューとカウンターのポリシーを読み込めませんでした。",
    noMenu: "公開中のカフェメニューがありません",
    noMenuDetail:
      "店頭で会計する前に、メニューデザイナーでカフェメニューを公開してください。",
    cafeMenu: "カフェメニュー",
    facts: (cash, terminal, queue) =>
      `${cash ? "現金 準備完了" : "現金 オフ"} · ${terminal} · 注文キュー ${queue}件`,
    terminal: {
      none: "決済端末なし",
      notReady: "決済端末 準備中",
      squareNotConnected: "Square 未接続",
      paymentsNotLinked: "カード決済 未連携",
      squareApp: "Square アプリ 準備完了",
      gmoStera: "GMO stera (LAN) 準備完了",
      squareTerminal: "Square Terminal 準備完了",
    },
    menuSections: "メニューのセクション",
    soldOut: "売り切れ",
    sellOutAsks: {
      open: (title) =>
        `${title}は売り切れです。欲しいと言ったお客様を記録します。`,
      title: (title) => `${title} · 売り切れ`,
      count: (asks) =>
        asks === null
          ? "今日の記録を読み込み中…"
          : asks === 0
            ? "今日はまだ記録がありません。"
            : `今日 ${asks}人のお客様が欲しいと言いました。`,
      customerAsked: "お客様が欲しいと言った",
      recorded: "記録しました。",
      undo: "取り消す",
      onSale: "販売中に戻りました。記録していません。",
      failed: "記録できませんでした。もう一度お試しください。",
    },
    options: "オプション",
    takeOne: (title, count) => `${title}を1個減らす（カートに${count}個）`,
    basketAndPayment: "店頭のカートと支払い",
    basket: "カート",
    viewBasket: (count) => `カート · ${count}個`,
    clear: "クリア",
    noItems: "まだ商品がありません。",
    each: (price) => `単価 ${price}`,
    subtotal: (count) => `小計 · ${count}個`,
    tax: (rate, included) => `消費税 ${rate}${included ? "（内税）" : ""}`,
    cash: "現金",
    exact: "ちょうど",
    cashReceived: "お預かり金額",
    cashReceivedOf: (total) => `お預かり金額（${total}）`,
    changeDue: "お釣り",
    recordingCash: "現金を記録中…",
    completeCashSale: (total) => `現金で会計（${total}）`,
    squareAppOnIpad: "この iPad の Square アプリ",
    terminalTender: "決済端末",
    methods: { card: "カード", felica: "FeliCa", qr_code: "QR" },
    ipadMethods: { card: "カードまたは電子マネー", qr_code: "PayPay" },
    openingSquare: "Square を開いています…",
    sendingToTerminal: "決済端末に送信中…",
    openSquareApp: (method) => `Square アプリを開く · ${method}`,
    chargeTerminal: (method) => `決済端末で請求 · ${method}`,
    noTender: "このカウンターには支払いを受ける方法がありません。",
    turnOnInCounters:
      "カウンターと決済で、現金を有効にするか決済端末を追加してください。",
    turnOn: "現金を有効にするか決済端末を追加",
    lessThanBasket: "お預かり金額がカートの合計より少なくなっています。",
    lessThanSale: "お預かり金額が会計の合計より少なくなっています。",
    actionFailed: "レジの操作に失敗しました。",
    saleComplete: "会計完了",
    paymentInProgress: "支払い処理中",
    pickupCode: "受け取り番号",
    change: "お釣り",
    cashRefundOnly: " · 返金は現金のみ",
    handingOver: "お渡し中…",
    handOverNow: "今すぐお渡し",
    handedOver: "お客様にお渡ししました。",
    newSale: "新しい会計",
    queueAndNewSale: "注文キューに送って新しい会計",
    cancelSale: "会計をキャンセル",
    sendingCancellation: "送信中…",
    cancellationWaits:
      "キャンセルはオーナーまたは管理者の承認を待っています。返金と在庫の変更は承認の後に行われます。",
    openOrders: "注文ページで承認する",
    saleCancelled: "この会計はキャンセル済みです。",
    checking: "確認中…",
    checkTerminal: "決済端末を確認",
    cancelling: "取り消し中…",
    cancelCollection: "支払いの受け付けを取り消す",
    cashToSettle: "会計を精算するお預かり金額",
    cashOrExact: "お預かり金額（空欄なら合計ちょうど）",
    switchToCash: "現金に切り替え",
    drawer: {
      customize: "商品をカスタマイズ",
      add: (quantity, total) => `${quantity}個を追加 · ${total}`,
      required: "（必須）",
      included: "追加料金なし",
      quantity: "数量",
    },
    stepper: {
      count: (of) => `${of}の数`,
      remove: (of) => `${of}を外す`,
      decrease: (of) => `${of}を減らす`,
      increase: (of) => `${of}を増やす`,
    },
    receipt: {
      printerOffline:
        "レシートプリンターがオフラインです。ブラウザーでレシートを印刷します。",
      unreachable:
        "Kiji Pantry からプリンターに接続できませんでした。ブラウザーで印刷できます。",
      printing: "印刷中…",
      printInBrowser: "ブラウザーで印刷",
      job: printerJobJapanese,
    },
  },
});

export type RegisterMessages = (typeof REGISTER_MESSAGES)["en"];

/** What the printer did with a job, in Japanese; `counterPrinterJobMessage` words it in English. */
function printerJobJapanese(job: CounterPrinterJob): string {
  const thing =
    job.task === "receipt_print"
      ? "レシートの印刷"
      : "キャッシュドロワーの操作";
  switch (job.state) {
    case "done":
      return job.task === "receipt_print"
        ? "レシートを印刷しました。"
        : "キャッシュドロワーが開きました。";
    case "sent":
      return `${thing}をプリンターに送りましたが、まだ応答がありません。もう一度試す前にプリンターを確認してください。`;
    case "offline":
      return "プリンターが店内ネットワークで応答しません。電源とネットワークケーブルを確認してください。";
    case "paper_out":
      return "プリンターの用紙がありません。新しいロール紙を入れてから、もう一度印刷してください。";
    case "cover_open":
      return "プリンターのカバーが開いています。閉じてから、もう一度印刷してください。";
    case "no_drawer":
      return "プリンターにキャッシュドロワーが接続されていません。鍵でドロワーを開けてください。";
    case "unknown_device":
      return "店舗ゲートウェイがこのプリンターを認識していません。ゲートウェイのコンピューターでプリンターの一覧を確認してください。";
    case "result_unknown":
      return job.task === "receipt_print"
        ? "印刷中にプリンターが止まりました。プリンターを確認してください。レシートが印刷されている可能性があります。"
        : "操作中にプリンターが止まりました。キャッシュドロワーを確認してください。開いている可能性があります。";
    case "no_printer":
      return "このカウンターにはレシートプリンターが設定されていません。";
    case "gateway_offline":
      return "店舗ゲートウェイがオフラインのため、プリンターに指示が届きませんでした。";
  }
}
