import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Books page (Plan 110). An account shows its name in the
 * language of the Portal, from the chart. Amounts and months come from `Intl`
 * in the same language.
 */
export const BOOKS_MESSAGES = defineMessages({
  en: {
    page: "Books",
    loading: "Loading the books",
    failed: "The books could not be read.",
    retry: "Try again",
    adminOnly: "Only an admin or the owner can see the books.",
    unavailable:
      "The books do not answer now. Nothing changed. Try again in a minute.",
    refused: {
      entry_unbalanced:
        "The debits and the credits differ. Nothing was posted.",
      period_closed: "That month is closed. Use a date in an open month.",
      period_before_books:
        "The date is before the first month of the books. Nothing was posted.",
      entry_already_reversed:
        "This entry is already reversed. Nothing changed.",
      entry_is_reversal:
        "This entry is a reversal, and a reversal cannot be reversed. Post a new entry instead.",
      books_already_set_up: "The books are already set up. Nothing changed.",
    },
    setUp: {
      title: "Set up the books",
      detail:
        "Pantry keeps the books of the shop: each sale, purchase and payment becomes an entry, and your accountant gets each month in the format of their software. Start with the balances on the first day of the books, from your accountant's last trial balance. A new company enters its capital.",
      form: "Business form",
      company: "Company",
      soleProprietor: "Sole proprietor",
      yearStart: "First month of the business year",
      firstMonth: "First month of the books",
      taxMethod: "Consumption tax method",
      standard: "Standard (本則課税)",
      simplified: "Simplified (簡易課税)",
      exempt: "Exempt (免税事業者)",
      openingMemo: "Opening balances",
      opening: "Balances on the first day",
      balance: "Balance",
      submit: "Set up the books",
      submitting: "Setting up…",
    },
    months: {
      label: "Months of the books",
      month: "Month",
      state: "State",
      entries: "Entries",
      open: "Open",
      closing: "Closing",
      closed: "Closed",
      empty: "No entries yet.",
    },
    month: {
      trialBalance: "Trial balance (残高試算表)",
      account: "Account",
      opening: "Opening",
      debit: "Debit",
      credit: "Credit",
      closing: "Closing",
      total: "Total",
      entries: "Entries",
      noEntries: "No entries in this month.",
      openLedger: (account: string) => `Open the ledger of ${account}`,
    },
    ledger: {
      back: "Back to the month",
      title: (account: string) => `${account} (総勘定元帳)`,
      date: "Date",
      memo: "Memo",
      balance: "Balance",
      openingRow: "Opening balance",
      closingRow: "Closing balance",
      noRows: "No lines in this month.",
    },
    entry: {
      reversal: "Reversal",
      reversed: "Reversed",
      replacement: "Correction",
      reverse: "Reverse…",
      reason: "Why is the entry reversed?",
      confirm: "Reverse the entry",
      reversing: "Reversing…",
      cancel: "Cancel",
      consequence:
        "The books get a new entry with each line on the other side. This entry stays.",
    },
    manual: {
      open: "New entry",
      title: "New entry (振替伝票)",
      date: "Date",
      memo: "Memo",
      submit: "Post the entry",
      posting: "Posting…",
      posted: "The entry is in the books.",
    },
    lines: {
      label: "Lines",
      account: "Account",
      chooseAccount: "Choose an account",
      subAccount: "Sub-account",
      none: "None",
      side: "Side",
      amount: "Amount with tax",
      add: "Add a line",
      remove: "Remove the line",
      totals: (debit: string, credit: string) =>
        `Debits ${debit}, credits ${credit}.`,
      unbalanced: (difference: string) =>
        `The debits and the credits differ by ${difference}.`,
      balanced: "The debits and the credits agree.",
    },
  },
  ja: {
    page: "帳簿",
    loading: "帳簿を読み込んでいます",
    failed: "帳簿を読み込めませんでした。",
    retry: "もう一度試す",
    adminOnly: "帳簿を見られるのは管理者とオーナーだけです。",
    unavailable:
      "帳簿が今は応答しません。何も変わっていません。1分後にもう一度試してください。",
    refused: {
      entry_unbalanced: "借方と貸方が一致しません。仕訳は記帳されていません。",
      period_closed:
        "その月は締められています。開いている月の日付にしてください。",
      period_before_books:
        "日付が帳簿の最初の月より前です。仕訳は記帳されていません。",
      entry_already_reversed:
        "この仕訳はすでに取り消されています。何も変わっていません。",
      entry_is_reversal:
        "この仕訳は取消の仕訳なので、取り消せません。新しい仕訳を記帳してください。",
      books_already_set_up:
        "帳簿はすでに始まっています。何も変わっていません。",
    },
    setUp: {
      title: "帳簿を始める",
      detail:
        "Pantry がお店の帳簿をつけます。売上、仕入、支払いがそれぞれ仕訳になり、税理士には毎月、その会計ソフトの形式で渡します。まず、帳簿の初日の残高を入力します。税理士の最新の残高試算表から写してください。新しい会社は資本金を入力します。",
      form: "事業の形態",
      company: "法人",
      soleProprietor: "個人事業主",
      yearStart: "事業年度の最初の月",
      firstMonth: "帳簿の最初の月",
      taxMethod: "消費税の計算方法",
      standard: "本則課税",
      simplified: "簡易課税",
      exempt: "免税事業者",
      openingMemo: "開始残高",
      opening: "初日の残高",
      balance: "残高",
      submit: "帳簿を始める",
      submitting: "準備しています…",
    },
    months: {
      label: "帳簿の月",
      month: "月",
      state: "状態",
      entries: "仕訳",
      open: "記帳中",
      closing: "締め処理中",
      closed: "締め済み",
      empty: "まだ仕訳はありません。",
    },
    month: {
      trialBalance: "残高試算表",
      account: "勘定科目",
      opening: "前月繰越",
      debit: "借方",
      credit: "貸方",
      closing: "残高",
      total: "合計",
      entries: "仕訳",
      noEntries: "この月の仕訳はありません。",
      openLedger: (account: string) => `${account}の元帳を開く`,
    },
    ledger: {
      back: "月に戻る",
      title: (account: string) => `${account}（総勘定元帳）`,
      date: "日付",
      memo: "摘要",
      balance: "残高",
      openingRow: "前月繰越",
      closingRow: "次月繰越",
      noRows: "この月の明細はありません。",
    },
    entry: {
      reversal: "取消",
      reversed: "取消済み",
      replacement: "訂正",
      reverse: "取り消す…",
      reason: "取り消す理由",
      confirm: "仕訳を取り消す",
      reversing: "取り消しています…",
      cancel: "やめる",
      consequence:
        "貸借を逆にした新しい仕訳が帳簿に入ります。この仕訳は残ります。",
    },
    manual: {
      open: "新しい仕訳",
      title: "新しい仕訳（振替伝票）",
      date: "日付",
      memo: "摘要",
      submit: "仕訳を記帳する",
      posting: "記帳しています…",
      posted: "仕訳を帳簿に記帳しました。",
    },
    lines: {
      label: "明細",
      account: "勘定科目",
      chooseAccount: "勘定科目を選ぶ",
      subAccount: "補助科目",
      none: "なし",
      side: "貸借",
      amount: "税込金額",
      add: "行を追加",
      remove: "行を削除",
      totals: (debit: string, credit: string) =>
        `借方 ${debit}、貸方 ${credit}。`,
      unbalanced: (difference: string) =>
        `借方と貸方が ${difference} 合いません。`,
      balanced: "借方と貸方が一致しています。",
    },
  },
});

export type BooksText = (typeof BOOKS_MESSAGES)["en"];
