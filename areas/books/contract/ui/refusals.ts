/**
 * The words of each refusal of the books, in English and Japanese. The Books
 * page shows them, and an operation of the books answers with them (FND-12),
 * so a person reads the same sentence from the page, a card and the agent.
 */
export const BOOKS_REFUSAL_WORDS = {
  entry_unbalanced: {
    en: "The debits and the credits differ. Nothing was posted.",
    ja: "借方と貸方が一致しません。仕訳は記帳されていません。",
  },
  period_closed: {
    en: "That month is closed. Use a date in an open month.",
    ja: "その月は締められています。開いている月の日付にしてください。",
  },
  period_closing: {
    en: "That month is closing now. Wait a few minutes, then try again. Nothing was posted.",
    ja: "その月は締め処理中です。数分待ってから、もう一度してください。仕訳は記帳されていません。",
  },
  period_before_books: {
    en: "The date is before the first month of the books. Nothing was posted.",
    ja: "日付が帳簿の最初の月より前です。仕訳は記帳されていません。",
  },
  entry_already_reversed: {
    en: "This entry is already reversed. Nothing changed.",
    ja: "この仕訳はすでに取り消されています。何も変わっていません。",
  },
  entry_already_replaced: {
    en: "This entry already has a correction. Nothing changed.",
    ja: "この仕訳はすでに訂正されています。何も変わっていません。",
  },
  entry_is_reversal: {
    en: "This entry is a reversal, and a reversal cannot be changed. Post a new entry instead.",
    ja: "この仕訳は取消の仕訳なので、変更できません。新しい仕訳を記帳してください。",
  },
  books_already_set_up: {
    en: "The books are already set up. Nothing changed.",
    ja: "帳簿はすでに始まっています。何も変わっていません。",
  },
  draft_not_waiting: {
    en: "This row no longer waits: somebody confirmed it or set it aside. Nothing changed.",
    ja: "この行はもう確認待ちではありません。誰かが確認したか、除外しました。何も変わっていません。",
  },
  decision_stale: {
    en: "This row changed since the page showed it. Look at it again, then confirm.",
    ja: "この行は表示した後に変わりました。もう一度見てから確認してください。",
  },
  receipt_already_added: {
    en: "This file is already in the books. Nothing changed.",
    ja: "このファイルはすでに帳簿にあります。何も変わっていません。",
  },
  books_receipt_invalid: {
    en: "Pantry takes a photo (JPEG, PNG or WebP) or a PDF of at most 10 MB. Nothing was added.",
    ja: "写真（JPEG、PNG、WebP）または PDF で、10 MB までのファイルを使えます。何も追加していません。",
  },
  document_not_found: {
    en: "The file is not in the books.",
    ja: "そのファイルは帳簿にありません。",
  },
  stock_month_not_ended: {
    en: "The month has not ended. Post its stock after its last day.",
    ja: "その月はまだ終わっていません。月末の後に棚卸を記帳してください。",
  },
  stock_later_month_posted: {
    en: "A later month has its stock in the books already. Nothing was posted.",
    ja: "後の月の棚卸がすでに記帳されています。何も記帳していません。",
  },
  books_account_missing: {
    en: "The chart of the books has no account that this needs. Nothing changed.",
    ja: "帳簿の勘定科目表に、必要な科目がありません。何も変わっていません。",
  },
  books_bank_needed: {
    en: "The shop has more than one bank account. Choose the one that pays. Nothing was added.",
    ja: "銀行口座が複数あります。支払元の口座を選んでください。何も追加していません。",
  },
  books_schedule_invalid: {
    en: "The schedule does not add up: each row needs a date, the principal, the interest and the balance after it, and the principal must sum to the drop of the balance. Nothing was added.",
    ja: "返済予定表が合いません。各行に日付、元金、利息、返済後の残高が必要で、元金の合計が残高の減少と一致する必要があります。何も追加していません。",
  },
  fixed_entry_posted: {
    en: "A month from that month on has the entry of this contract. Reverse that entry first, or end it from a later month.",
    ja: "その月以降に、この契約の仕訳があります。先にその仕訳を取り消すか、より後の月から終了してください。",
  },
  fixed_entry_ended: {
    en: "This contract has ended already. Nothing changed.",
    ja: "この契約はすでに終了しています。何も変わっていません。",
  },
  period_not_ended: {
    en: "That month or business year has not ended. Try again after its last day.",
    ja: "その月または事業年度はまだ終わっていません。最終日の後にもう一度お試しください。",
  },
  books_asset_rule_invalid: {
    en: "The law does not allow this write-off rule for this asset now. Choose a rule from the list. Nothing was added.",
    ja: "この資産には、その償却方法を今は使えません。一覧から方法を選んでください。何も追加していません。",
  },
  fixed_asset_written_off: {
    en: "This asset has a write-off in the business year of that date or a later one. Reverse that entry in the journal first. Nothing changed.",
    ja: "その日付の事業年度以降に、この資産の減価償却の仕訳があります。先に仕訳帳でその仕訳を取り消してください。何も変わっていません。",
  },
  fixed_asset_retired: {
    en: "This asset is out of use from another date already. Nothing changed.",
    ja: "この資産はすでに別の日付で除却されています。何も変わっていません。",
  },
  depreciation_over_limit: {
    en: "An amount is above the limit of the write-off of the year. Nothing was posted.",
    ja: "当期の償却限度額を超える金額があります。何も記帳していません。",
  },
  year_months_open: {
    en: "A month of this business year or an earlier year is not closed. Close each month first. The year is not closed.",
    ja: "この事業年度の月、または前の事業年度がまだ締められていません。先に各月を締めてください。年度は締められていません。",
  },
  year_drafts_waiting: {
    en: "Rows wait in the journal of this business year. Confirm each one or set it aside. The year is not closed.",
    ja: "この事業年度の仕訳帳に確認待ちの行があります。確定するか、対象外にしてください。年度は締められていません。",
  },
  year_checks_open: {
    en: "A check of the year end is open. Look at the list again. The year is not closed.",
    ja: "決算の確認に、まだ通っていない項目があります。一覧をもう一度見てください。年度は締められていません。",
  },
  close_proof_mismatch: {
    en: "The books changed since the page showed them. Look at the figures again, then close. Nothing is closed.",
    ja: "表示した後に帳簿が変わりました。金額をもう一度見てから締めてください。何も締めていません。",
  },
  close_running: {
    en: "Another close of this month runs now. Wait for it, then look at the month again. Nothing changed.",
    ja: "この月の締めを、ほかの人がいま実行しています。終わるのを待ってから、もう一度月を見てください。何も変わっていません。",
  },
  books_close_unconfirmed: {
    en: "The close stopped before its end. Entries of the close are possibly in the books, and the month is possibly closed. Look at the month. If it is open, close it again.",
    ja: "締めは最後まで進む前に止まりました。締めの仕訳が帳簿に入っている可能性があり、月が締められている可能性もあります。月を確認してください。開いている場合は、もう一度締めてください。",
  },
  year_closed: {
    en: "This business year is closed. It takes no write-off and no change.",
    ja: "この事業年度は締め済みです。減価償却も変更も入りません。",
  },
  year_not_found: {
    en: "The books have no business year for that month. Nothing changed.",
    ja: "その月の事業年度は帳簿にありません。何も変わっていません。",
  },
  books_request_invalid: {
    en: "A value of the request does not fit. Check each field. Nothing changed.",
    ja: "入力できない値があります。各項目を確かめてください。何も変わっていません。",
  },
  books_bill_not_open: {
    en: "This bill is paid already, or the books do not have it. Nothing was posted.",
    ja: "この請求書は支払済みか、帳簿にありません。記帳されていません。",
  },
  books_supplier_unchecked: {
    en: "The sender of this bill is not linked to the supplier. Check the supplier in the document, tick the box, then confirm. Nothing was posted.",
    ja: "この請求書の送信者は仕入先に紐付いていません。書類で仕入先を確認し、チェックを入れてから確認してください。記帳されていません。",
  },
  books_paper_changed: {
    en: "The tax office changed the blank PDF of this form, so Pantry filled nothing: the boxes can be in other places now. Use Print, and copy the boxes onto the form by hand.",
    ja: "この様式のPDFが差し替えられたため、Pantryは記入していません。欄の位置が変わっている可能性があります。「印刷」で各欄を出力し、様式に手書きで写してください。",
  },
  books_not_set_up: {
    en: "The books are not set up yet. Set them up on the Books page first. Nothing changed.",
    ja: "帳簿はまだ始まっていません。先に「帳簿」のページで設定してください。何も変わっていません。",
  },
  entry_not_found: {
    en: "The books have no such entry. Nothing changed.",
    ja: "その仕訳は帳簿にありません。何も変わっていません。",
  },
  source_conflict: {
    en: "An earlier request with this key had other values. Nothing was posted.",
    ja: "同じキーで、別の内容の依頼がすでにあります。記帳されていません。",
  },
  account_unknown: {
    en: "The chart of the books has no such account. Nothing was posted.",
    ja: "その勘定科目は帳簿の勘定科目表にありません。記帳されていません。",
  },
  sub_account_unknown: {
    en: "The account has no such sub-account. Nothing was posted.",
    ja: "その補助科目はありません。記帳されていません。",
  },
  tax_category_unknown: {
    en: "The books have no such tax category. Nothing was posted.",
    ja: "その税区分は帳簿にありません。記帳されていません。",
  },
  entry_line_invalid: {
    en: "A line of the entry does not fit its account. Nothing was posted.",
    ja: "仕訳の行に、科目に合わない値があります。記帳されていません。",
  },
  invoice_state_invalid: {
    en: "The invoice state of a line does not fit. Nothing was posted.",
    ja: "行のインボイス区分が合いません。記帳されていません。",
  },
  books_clearing_line_missing: {
    en: "The payment has no line that pairs with a bill that it clears. Nothing was posted.",
    ja: "消し込む請求書と対になる行が、支払の仕訳にありません。記帳されていません。",
  },
  books_supplier_not_found: {
    en: "The shop has no such supplier. Nothing was posted.",
    ja: "その仕入先はありません。記帳されていません。",
  },
  books_card_unknown: {
    en: "The shop has no such card. Choose a card of the shop. Nothing was posted.",
    ja: "そのカードはありません。お店のカードを選んでください。記帳されていません。",
  },
  statement_line_not_found: {
    en: "The statement has no such line. Nothing changed.",
    ja: "その明細行はありません。何も変わっていません。",
  },
  statement_line_not_waiting: {
    en: "This line does not wait for a fee: it is in the books already, or it is not a payout of KOMOJU or GMO. Nothing changed.",
    ja: "この明細行は手数料の入力待ちではありません。すでに記帳されているか、KOMOJUまたはGMOの入金ではありません。何も変わっていません。",
  },
  statement_amount_differs: {
    en: "The amounts do not add up to the amount of the statement line. Nothing was posted.",
    ja: "金額の合計が明細行の金額と一致しません。記帳されていません。",
  },
  books_read_too_large: {
    en: "The books have more rows than one step reads. Nothing changed.",
    ja: "帳簿の行数が、一度に読める数を超えています。何も変わっていません。",
  },
  books_limit_unchanged: {
    en: "The limit is this amount already. Nothing changed.",
    ja: "上限はすでにこの金額です。何も変わっていません。",
  },
  fixed_entry_not_found: {
    en: "The books have no such fixed entry. Nothing changed.",
    ja: "その固定仕訳は帳簿にありません。何も変わっていません。",
  },
  month_close_checks_fail: {
    en: "The month cannot close yet: a check of the close fails. Nothing changed.",
    ja: "この月はまだ締められません。締めの確認項目に合わないものがあります。何も変わっていません。",
  },
  month_already_closed: {
    en: "The month is closed already. Nothing changed.",
    ja: "この月はすでに締められています。何も変わっていません。",
  },
  books_asset_class_unknown: {
    en: "The books have no such asset class for this shop. Nothing changed.",
    ja: "この事業形態にその資産の種類はありません。何も変わっていません。",
  },
  books_holder_unknown: {
    en: "The holder of a card is an operator, an admin or the owner. Nothing changed.",
    ja: "カードの保有者は、オペレーター、管理者またはオーナーにしてください。何も変わっていません。",
  },
  statement_account_unknown: {
    en: "The books have no such bank account or card. Nothing changed.",
    ja: "その銀行口座またはカードは帳簿にありません。何も変わっていません。",
  },
  books_refused: {
    en: "The books refused this step. Look at the books before you try again.",
    ja: "帳簿がこの操作を受け付けませんでした。もう一度試す前に、帳簿を確認してください。",
  },
} as const satisfies Readonly<
  Record<string, Readonly<{ en: string; ja: string }>>
>;

export type BooksRefusalCode = keyof typeof BOOKS_REFUSAL_WORDS;

/** The sentence of each refusal in one language, for the catalogue of the page. */
export function booksRefusalText(
  language: "en" | "ja",
): Readonly<Record<BooksRefusalCode, string>> {
  const text = {} as Record<BooksRefusalCode, string>;
  for (const code of Object.keys(BOOKS_REFUSAL_WORDS) as BooksRefusalCode[])
    text[code] = BOOKS_REFUSAL_WORDS[code][language];
  return text;
}
