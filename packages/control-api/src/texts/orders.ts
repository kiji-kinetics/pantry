import { defineServerTexts } from "@kiji-kinetics/std/language";

/**
 * The refusals that the server words for a proposal of the Orders page: the
 * record of a refund that staff made in KOMOJU and the resolution of a
 * payment with no order. The price step of a menu item and the
 * missing-tracking rows of Agent operations are here too. Sous Chef reads the
 * same English sentences. The server sends the English sentence
 * (`ORDER_TEXTS.text`), and the Portal shows the sentence of its person's
 * language (`ORDER_TEXTS.in`).
 */
export const ORDER_TEXTS = defineServerTexts({
  // A refund, or the record of a refund that staff made in KOMOJU.
  "This order has no payment that can take a refund.":
    "この注文には、返金できる決済がありません。",
  "This order has more than one payment. A person must refund it from the order in the Portal.":
    "この注文には複数の決済があります。Portal の注文から、担当者が返金してください。",
  "Order line {orderLineId} is not on this order, or is named twice. Read the order again.":
    "注文の明細 {orderLineId} はこの注文にないか、2 回指定されています。注文を読み込み直してください。",
  'The refund for "{title}" must be from 1 to {whole} in minor units.':
    "「{title}」の返金額は、通貨の最小単位で 1 から {whole} の間にしてください。",
  "This order cannot take a whole refund, because of an earlier refund or a part that is not on a line. Name the lines to refund.":
    "以前の返金があるか、明細にない金額が含まれるため、この注文は全額を返金できません。返金する明細を指定してください。",
  "The refund is more than the payment. Check the amounts.":
    "返金額が決済の金額を超えています。金額を確認してください。",
  "This order has no konbini, bank transfer or Pay-easy payment that can take a refund record. Refund a card or app payment with a normal refund.":
    "この注文には、返金を記録できるコンビニ・銀行振込・ペイジーの決済がありません。カードやアプリの決済は、通常の返金で返金してください。",
  "The refund must be at least 1.": "返金額は 1 以上にしてください。",
  "The refund is more than the payment still holds: at most {refundable} in minor units.":
    "返金額が、決済に残っている金額を超えています。上限は通貨の最小単位で {refundable} です。",
  "The refund is more than the order's lines. A refund of shipping must be recorded by a person in the Portal.":
    "返金額が注文の明細の合計を超えています。送料の返金は、Portal で担当者が記録してください。",
  "KOMOJU's refund id has no space and at most 128 characters. Copy it from the refund in KOMOJU's dashboard.":
    "KOMOJU の返金 ID は、空白を含まない 128 文字以内の文字列です。KOMOJU の管理画面の返金からコピーしてください。",
  "This order no longer exists.": "この注文はもう存在しません。",
  "The order changed since that read: it is now at revision {revision}. Read it again.":
    "読み込んだ後に注文が変わりました。現在はリビジョン {revision} です。注文を読み込み直してください。",
  "This order has no refund policy that Kiji Pantry can read. A person must refund it from the order in the Portal.":
    "この注文には、Kiji Pantry が読み取れる返金ポリシーがありません。Portal の注文から、担当者が返金してください。",

  // A payment with no order.
  "No payment with this id waits for review. Read the review list again.":
    "この ID の決済は確認を待っていません。要確認の一覧を読み込み直してください。",
  "This payment is already resolved. Read the review list again.":
    "この決済はすでに対応済みです。要確認の一覧を読み込み直してください。",
  "This is a refund with no answer. Record it as refunded, after the refund is in the provider's dashboard.":
    "これは応答のない返金です。決済サービスの管理画面に返金があることを確認してから、返金済みとして記録してください。",
  "This payment changed since that read: it is now at revision {revision}. Read the review list again.":
    "読み込んだ後にこの決済が変わりました。現在はリビジョン {revision} です。要確認の一覧を読み込み直してください。",

  // The price of a menu item.
  "That item is not on the published menu. Read the boards again with menu_board_read and use an itemId from its items.":
    "この商品は公開中のメニューにありません。menu_board_read でボードを読み込み直し、その商品の itemId を使ってください。",
  "That item has no listed price now, so its price cannot change here.":
    "この商品には現在掲載中の価格がないため、ここでは価格を変更できません。",
  "The price of this item changed. Read the page again.":
    "この商品の価格が変わりました。ページを読み込み直してください。",

  // A shipment that waits for its tracking number (Agent operations).
  "This fulfillment has a shipping label and is waiting for its tracking reference to be attached.":
    "この出荷には配送ラベルがあり、追跡番号の追加を待っています。",
  "Attach tracking": "追跡番号を追加",
});
