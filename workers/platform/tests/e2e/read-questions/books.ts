/** Questions of a baker for each read of the Books, not the words of the read. */
export const BOOKS_QUESTIONS = {
  "books_month_checks.read": {
    en: [
      "Is November ready to be closed in the books?",
      "Which days did we forget to close last month?",
      "Something stops the monthly closing. What is it?",
    ],
    ja: [
      "11月の帳簿はもう締めても大丈夫ですか？",
      "先月、レジ締めを忘れた日はありますか？",
      "月次の締めが進まない理由を教えてください。",
    ],
  },
  "bill_suppliers.read": {
    en: [
      "How much money do we still owe the flour mill?",
      "Which supplier have we not paid for the longest time?",
      "Did any delivery arrive for which we have no bill?",
    ],
    ja: [
      "製粉会社への支払いはあといくら残っていますか？",
      "支払いがいちばん遅れている仕入先はどこですか？",
      "納品されたのに請求書が届いていないものはありますか？",
    ],
  },
  "books_document.read": {
    en: [
      "May I throw away the paper of this receipt?",
      "Who added this scanned bill, and when?",
      "Why is this receipt photo marked as a copy?",
    ],
    ja: [
      "このレシートの紙は捨てても大丈夫ですか？",
      "この請求書のスキャンは誰がいつ追加しましたか？",
      "この領収書の写真はなぜコピー扱いですか？",
    ],
  },
  "books_year_files.read": {
    en: [
      "Which files do I load into e-Tax for this business year?",
      "What must I still type by hand for the tax office?",
      "Do we have the CSV of the balance sheet for the tax return?",
    ],
    ja: [
      "今年度の申告でe-Taxに読み込むファイルは何ですか？",
      "税務署の様式で、手で入力しないといけないものはどれですか？",
      "決算書の申告用CSVはもうありますか？",
    ],
  },
  "books_year_facts.read": {
    en: [
      "How much interim tax did I type in for this year?",
      "Which number of employees does the tax calculation use?",
      "Did I already answer the question about the small invoice issuer?",
    ],
    ja: [
      "今年の中間納付はいくらで入力してありますか？",
      "税金の計算では従業員を何人にしていますか？",
      "簡易課税の事業区分は何にしてありますか？",
    ],
  },
  "books_archive.read": {
    en: [
      "If I close the shop, which months of the books can I still download?",
      "Did I confirm that I keep the accounting records myself?",
      "How many years of books does Pantry keep for us?",
    ],
    ja: [
      "お店を閉めた後、どの月の帳簿をダウンロードできますか？",
      "帳簿を自分で保管すると回答しましたか？",
      "Pantryには何年分の帳簿が保存されていますか？",
    ],
  },
} as const;
