/** Questions of a baker for each read of the Café, not the words of the read. */
export const CAFE_QUESTIONS = {
  "terminals.read": {
    en: [
      "Can customers pay by card at the counter?",
      "Why does the card reader not work?",
      "Which of our shops has a card terminal?",
    ],
    ja: [
      "カウンターでカード払いはできますか？",
      "カードリーダーが使えないのはなぜですか？",
      "決済端末はどの店舗にありますか？",
    ],
  },
  "menu_publication.read": {
    en: [
      "Which items do guests see on the menu now?",
      "Can we put the new menu online today?",
      "Why is the lemon tart not on the published menu?",
    ],
    ja: [
      "今お客様に見えているメニューは何ですか？",
      "新しいメニューはもう公開できますか？",
      "レモンタルトが公開中のメニューにないのはなぜですか？",
    ],
  },
  "menu_screens.read": {
    en: [
      "Is the TV above the counter still on?",
      "Which screen shows the drinks board?",
      "Do the screens in the shop show the latest version?",
    ],
    ja: [
      "カウンターの上のテレビは今ついていますか？",
      "ドリンクのボードを映している画面はどれですか？",
      "店内の画面は最新の内容になっていますか？",
    ],
  },
  "sale_receipt.read": {
    en: [
      "Did the receipt of that sale print?",
      "How much change did the last customer get?",
      "Is the invoice number on this receipt?",
    ],
    ja: [
      "さっきの会計のレシートは印刷されましたか？",
      "このお客様へのお釣りはいくらでしたか？",
      "このレシートに登録番号は入っていますか？",
    ],
  },
  "counter_register.read": {
    en: [
      "Is the till ready to open?",
      "Which orders wait at the counter for pickup?",
      "Is the receipt printer of the register connected?",
    ],
    ja: [
      "レジはもう使える状態ですか？",
      "カウンターで受け取りを待っている注文はどれですか？",
      "レジのレシートプリンターはつながっていますか？",
    ],
  },
} as const;
