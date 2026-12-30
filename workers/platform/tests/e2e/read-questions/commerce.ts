export const COMMERCE_QUESTIONS = {
  "supplier_payouts.read": {
    en: [
      "Did we pay the flour mill this month?",
      "Which transfers to our suppliers are still open?",
      "Is there a payment to a vendor that nobody can match?",
    ],
    ja: [
      "今月、製粉所への支払いは済みましたか？",
      "仕入先への振込で、まだ終わっていないものはどれですか？",
      "業者への送金で問題が出ているものはありますか？",
    ],
  },
  "supplier_payout.read": {
    en: [
      "When did the transfer to the dairy arrive?",
      "Why did the payment to the egg farm come back?",
      "Show me the history of this payout to the mill.",
    ],
    ja: [
      "乳業メーカーへの振込はいつ届きましたか？",
      "卵の業者への支払いはなぜ戻ってきたのですか？",
      "製粉所へのこの振込の履歴を見せてください。",
    ],
  },
  "commerce_system.read": {
    en: [
      "Is our online shop turned on?",
      "When did Pantry last sync with the shop?",
      "Is the shop system set up already?",
    ],
    ja: [
      "うちのネットショップはもう有効になっていますか？",
      "ショップとの最後の同期はいつですか？",
      "販売システムの設定は終わっていますか？",
    ],
  },
  "stock_deliveries.read": {
    en: [
      "When does the butter arrive?",
      "Which orders from our suppliers are late?",
      "Did all of the sugar come this week?",
      "What do we need to order from a supplier?",
    ],
    ja: [
      "バターはいつ届きますか？",
      "今週の納品予定を教えてください。",
      "注文した砂糖は全部入荷しましたか？",
      "まだ発注していないものはありますか？",
    ],
  },
  "commerce_action.read": {
    en: [
      "Did the owner approve my new price?",
      "Has the refund that you proposed gone through?",
      "Is the menu change still waiting for approval?",
    ],
    ja: [
      "新しい値段の提案は承認されましたか？",
      "提案した返金はもう完了しましたか？",
      "メニューの変更はまだ承認待ちですか？",
    ],
  },
  "packing_slip.read": {
    en: [
      "What do I put in the box for this order?",
      "What does the gift card of this order say?",
      "Which name goes on the noshi?",
    ],
    ja: [
      "この注文の箱には何を入れますか？",
      "ギフトのメッセージには何と書いてありますか？",
      "のしにはどの名前を入れますか？",
    ],
  },
  "bank_payouts.read": {
    en: [
      "When does the money of the weekend reach our bank?",
      "Did Square send us anything this week?",
      "How much money is still on its way to our account?",
    ],
    ja: [
      "週末の売上はいつ銀行に入りますか？",
      "今週、スクエアから入金はありましたか？",
      "まだ口座に届いていないお金はいくらですか？",
    ],
  },
  "discounts.read": {
    en: [
      "Does the code SPRING10 still work?",
      "How many people used our Christmas coupon?",
      "Which promotions run at the moment?",
    ],
    ja: [
      "SPRING10のコードはまだ使えますか？",
      "クリスマスのクーポンは何人が使いましたか？",
      "今やっているキャンペーンは何ですか？",
    ],
  },
  "checkout_profiles.read": {
    en: [
      "Which checkout profile is live for the shop?",
      "Is there a checkout draft that is not published yet?",
      "What support contact do buyers see at the checkout?",
    ],
    ja: [
      "今有効なチェックアウトプロファイルはどれですか？",
      "まだ公開していないチェックアウトの下書きはありますか？",
      "チェックアウト画面に表示されるサポートの連絡先は何ですか？",
    ],
  },
  "product_photos.read": {
    en: [
      "Which photo of the lemon tart do buyers see first?",
      "How many pictures does the croissant have in the shop?",
      "In what order are the photos of the gift box?",
    ],
    ja: [
      "レモンタルトの写真で最初に表示されるのはどれですか？",
      "クロワッサンの商品写真は何枚ありますか？",
      "ギフトボックスの写真はどの順番で並んでいますか？",
    ],
  },
  // The last ones are the words of a task: "check the stock, find what is
  // short".
  "inventory.read": {
    en: [
      "Do we have enough butter for the weekend?",
      "What do we need to reorder?",
      "How many canelés are left?",
      "Check the stock.",
      "Find what is short.",
    ],
    ja: [
      "週末の分のバターは足りますか？",
      "そろそろ発注が必要なものは何ですか？",
      "カヌレはあと何個残っていますか？",
      "在庫を確認してください。",
      "不足しているものを調べてください。",
    ],
  },
  "orders.read": {
    en: [
      "A customer came back with ticket E-857. What did they buy?",
      "I must give money back for K-204. Which order is that?",
      "Was B-031 collected already?",
    ],
    ja: [
      "E-857のお客様が戻ってきました。何を買われましたか？",
      "K-204を返金したいのですが、どの注文ですか？",
      "B-031はもう受け取られましたか？",
    ],
  },
} as const;
