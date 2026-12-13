import type { BooksFixedEntriesPostResult } from "@kiji-kinetics/area-books-contract/ui/fixed-entries";
import type {
  BooksDayCloseCheck,
  BooksPayoutCheck,
  BooksStatementCheck,
  BooksPayoutsResult,
  BooksReceiptCheck,
} from "@kiji-kinetics/area-books-contract/ui/books-view";
import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Books page (Plan 110). An account shows its name in the
 * language of the Portal, from the chart. Amounts, dates and months come from
 * `Intl` in the same language.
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
      entry_already_replaced:
        "This entry already has a correction. Nothing changed.",
      entry_is_reversal:
        "This entry is a reversal, and a reversal cannot be changed. Post a new entry instead.",
      books_already_set_up: "The books are already set up. Nothing changed.",
      draft_not_waiting:
        "This row no longer waits: somebody confirmed it or set it aside. Nothing changed.",
      decision_stale:
        "This row changed since the page showed it. Look at it again, then confirm.",
      receipt_already_added:
        "This file is already in the books. Nothing changed.",
      books_receipt_invalid:
        "Pantry takes a photo (JPEG, PNG or WebP) or a PDF of at most 10 MB. Nothing was added.",
      document_not_found: "The file is not in the books.",
      stock_month_not_ended:
        "The month has not ended. Post its stock after its last day.",
      stock_later_month_posted:
        "A later month has its stock in the books already. Nothing was posted.",
      books_account_missing:
        "The chart of the books has no account that this needs. Nothing changed.",
      books_schedule_invalid:
        "The schedule does not add up: each row needs a date, the principal, the interest and the balance after it, and the principal must sum to the drop of the balance. Nothing was added.",
      fixed_entry_posted:
        "A month from that month on has the entry of this contract. Reverse that entry first, or end it from a later month.",
      fixed_entry_ended: "This contract has ended already. Nothing changed.",
      period_not_ended:
        "This month has not ended. Post its fixed entries after its last day.",
      books_bill_not_open:
        "This bill is paid already, or the books do not have it. Nothing was posted.",
      books_supplier_unchecked:
        "The sender of this bill is not linked to the supplier. Check the supplier in the document, tick the box, then confirm. Nothing was posted.",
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
      submit: "Set up the books",
      submitting: "Setting up…",
    },
    workbook: {
      sheets: "Sheets of the books",
      journal: "Journal",
      accounts: "Accounts",
      documents: "Documents",
      close: "Close",
      month: "Month",
      before: "The month before",
      after: "The month after",
      open: "Open",
      ended: "Open · the month has ended",
      closing: "Closing",
      closed: "Closed",
      newEntry: "New entry",
      addReceipt: "Add a receipt",
      bar: "The selected cell",
      download: "Download the month",
      downloadTitle:
        "A ZIP file of the month: the journal, the trial balance, the documents, the waste list and the stock list",
      postPayouts: "Post the payouts",
      postingPayouts: "Posting…",
      postPayoutsTitle:
        "Put each Square payout that reached the bank in this month in the books: the money at the bank, Square's fees and the card sales that it pays out",
      payoutsPosted: (result: BooksPayoutsResult) =>
        [
          result.posted === 0
            ? null
            : result.posted === 1
              ? "1 payout is in the books now."
              : `${result.posted} payouts are in the books now.`,
          result.waiting === 0
            ? null
            : result.waiting === 1
              ? "1 payout waits for you in the journal."
              : `${result.waiting} payouts wait for you in the journal.`,
          result.inBooks === 0
            ? null
            : result.inBooks === 1
              ? "1 payout was in the books already."
              : `${result.inBooks} payouts were in the books already.`,
          result.unread === 0
            ? null
            : `Pantry has not read ${result.unread === 1 ? "1 payout" : `${result.unread} payouts`} yet. Post again to read the rest.`,
        ]
          .filter((each) => each !== null)
          .join(" ") || "No Square payout reached the bank in this month.",
      postStock: "Post the month-end stock",
      postingStock: "Posting the stock…",
      postStockTitle:
        "Values the stock at the end of the month at the last purchase cost, keeps the stock list and posts its entries",
      stockPosted: (month: string) =>
        `The stock at the end of ${month} is in the books.`,
      postFixed: "Post the fixed entries",
      postFixedTitle:
        "Put the rent, the insurance, the subscriptions and the loan payments of this month in the books, one entry for each contract",
      fixedPosted: (result: BooksFixedEntriesPostResult) =>
        [
          result.posted === 0
            ? null
            : result.posted === 1
              ? "1 fixed entry is in the books now."
              : `${result.posted} fixed entries are in the books now.`,
          result.inBooks === 0
            ? null
            : result.inBooks === 1
              ? "1 was in the books already."
              : `${result.inBooks} were in the books already.`,
        ]
          .filter((each) => each !== null)
          .join(" ") || "No contract posts in this month.",
    },
    close: {
      notEnded: (month: string) => `${month} has not ended`,
      notEndedBody: (month: string, from: string) =>
        `A month closes after its last day. ${month} can close from ${from}, when each month before it is closed. The pack is ready when the month is closed.`,
      titles: {
        earlier: "The months before are closed",
        opening: "The books have their opening entry",
        days: "Each day with sales has a close",
        day_entries: "Each closed day is in the books",
        nothing_waits: "Nothing waits in the journal",
        drawer: "現金 (レジ) equals the float",
        safe: "現金 (金庫) equals the cash in the safe",
        bank: "Each bank account equals its statement",
        cards: "Each card equals its statement",
      },
      earlierOk: "Each month before it is closed.",
      earlierFail: (month: string) => `Close ${month} first.`,
      openingOk: (date: string, total: string) =>
        `${date}, ${total} on each side.`,
      openingFail: "The books have no opening entry.",
      daysOk: (count: number) =>
        count === 0
          ? "No day of the month has a close."
          : count === 1
            ? "1 closed day."
            : `${count} closed days.`,
      daysFail: (dates: string) =>
        `Sales with no close on ${dates}. A day closes only on its own day, so its sales go into the day that the shop closes next.`,
      entriesOk: (count: number, dates: string) =>
        count === 0
          ? "Each closed day has its entry."
          : `No entry for ${dates}. The close posts ${count === 1 ? "it" : "them"}.`,
      entriesFail: (dates: string) =>
        `${dates} cannot post by itself. Each one waits for a person in the journal.`,
      waitingOk: "0 rows wait.",
      waitingFail: (count: number) =>
        count === 1
          ? "1 row waits. Confirm it or set it aside in the journal."
          : `${count} rows wait. Confirm each one or set it aside in the journal.`,
      showJournal: "Show",
      drawerOk: (amount: string, date: string) =>
        `${amount}, the next float of the close of ${date}.`,
      drawerFail: (books: string, float: string, date: string) =>
        `The books show ${books}. The next float of the close of ${date} is ${float}.`,
      drawerTodo: (books: string) =>
        `No close in this month. The books show ${books}.`,
      safeTodo: (books: string) =>
        `The books show ${books}. Count the cash in the safe and enter it.`,
      safeOk: (counted: string) =>
        `Counted ${counted}. The books show the same.`,
      safePosted: (counted: string, difference: string) =>
        `Counted ${counted}. The close posts the difference of ${difference} to 現金過不足.`,
      safeFail: (
        counted: string,
        books: string,
        difference: string,
        short: boolean,
      ) =>
        `Counted ${counted}. The books show ${books}: ${difference} is ${short ? "missing" : "over"}. Count again, or post the difference to 現金過不足.`,
      statementNone: (kind: "bank" | "cards"): string =>
        kind === "bank"
          ? "No bank account yet. Add the shop's bank account to check it against its statement."
          : "No card yet. Add the shop's card to check it against its statement.",
      statementTodo: (month: string) =>
        `No statement for ${month} yet. Upload the CSV file of the bank or the card.`,
      statementOk: (amount: string, date: string) =>
        `${amount} on ${date}. The books and the statement agree.`,
      statementFail: (books: string, statement: string, date: string) =>
        `The books show ${books}. The statement shows ${statement} on ${date}.`,
      statementTitle: (name: string) => `${name} equals its statement`,
      countLabel: "Counted cash in the safe",
      countPlaceholder: "Counted",
      postDifference: "Post the difference to 現金過不足",
      posts: (count: number) =>
        count === 1
          ? "The close posts 1 entry"
          : `The close posts ${count} entries`,
      postsNone: "The close posts no entry.",
      columns: { date: "Date", entry: "Entry", amount: "Amount" },
      atClose: "At the close",
      never: "A closed month never opens again.",
      closeLabel: (month: string) => `Close ${month}…`,
      question: (month: string) => `Close ${month}?`,
      consequence:
        "A closed month never opens again. A later change goes into the first open month as a new entry.",
      confirm: "Close the month",
      closing: "Closing…",
      refused: (month: string, count: number) =>
        `${month} is not closed. ${count === 1 ? "1 check fails" : `${count} checks fail`}. Nothing changed in the books.`,
      closedNotice: (month: string) => `${month} is closed. The pack is ready.`,
      closedOn: (date: string) =>
        `Closed on ${date}. This month takes no new entry. A later change goes into the first open month.`,
      proofTitle: "The proof of the close",
      proofColumns: { account: "Account", amount: "Books", basis: "Proof" },
      basis: {
        next_float: "The next float of the last close",
        counted: "Counted in the safe",
        statement: "The closing balance of the statement",
      } as Readonly<Record<string, string>>,
      packTitle: "The accountant pack",
      demo: "The demo shows the checks. It closes nothing.",
    },
    statements: {
      title: "Bank and card statements",
      addBank: "Add a bank account",
      addCard: "Add a card",
      name: "Name",
      bankHint: "みずほ銀行 普通",
      cardHint: "三井住友カード",
      closingDay: "Closing day",
      closingDayHint: "15",
      add: "Add",
      adding: "Adding…",
      upload: "Upload the statement",
      uploadAgain: "Upload a file",
      uploading: "Reading…",
      show: "Show the lines",
      hide: "Hide the lines",
      columnsTitle: (file: string) => `Which column is which? ${file}`,
      columnsBody:
        "Pantry could not find the columns of this file by their names. Check them one time. Pantry keeps the map for the next files.",
      columnsNeeds: {
        date: "Date",
        text: "Text of the line",
        moneyOut: "Money out",
        moneyIn: "Money in",
        amount: "Amount (one column)",
        balance: "Balance after the line",
      },
      columnsNone: "None",
      columnsNote:
        "The balance column tells two equal lines apart, so no line gets in two times.",
      columnsKeep: "Keep the map and read the file",
      back: "Back",
      read: (added: number, known: number, matched: number, waiting: number) =>
        added === 0
          ? `No new line. The books had each of the ${known} lines.`
          : `${added} new ${added === 1 ? "line" : "lines"}: ${matched} match an entry, ${waiting} ${waiting === 1 ? "waits" : "wait"} in the journal.${known === 0 ? "" : ` The books had ${known} already.`}`,
      period: (from: string, to: string, count: number) =>
        `${from} to ${to} · ${count === 1 ? "1 line" : `${count} lines`}`,
      noFile: "No file of this month yet.",
      columns: {
        date: "Date",
        text: "Text",
        out: "Out",
        in: "In",
        amount: "Amount",
        balance: "Balance",
        entry: "Entry",
      },
      states: {
        matched: "In the books",
        at_close: "Posts at the month close",
        waiting: "No entry: waits in the journal",
        fee: "No entry: waits for the fee",
        open: "No entry",
      },
      fee: "Fee",
      feeNote: "Enter the fee from the statement of the payment provider.",
      postFee: "Post",
      addReceipt: "Add a receipt",
      noReceipt: "No receipt",
      closingBalance: (date: string, amount: string) =>
        `Balance on ${date}: ${amount}`,
      holder: "Card holder",
      holderNone: "Nobody: ask the admins",
      holderIs: (name: string | null) =>
        name === null
          ? "No card holder: Sous Chef asks the admins"
          : `Card holder: ${name}`,
      asked: (name: string | null, date: string) =>
        `Sous Chef asked ${name ?? "the admins"} for the receipt on ${date}.`,
      notAsked: (reason: "no_channel" | "not_sent", name: string | null) =>
        reason === "no_channel"
          ? name === null
            ? "Nobody was asked: the shop has no Slack channel for Sous Chef."
            : `Nobody was asked: ${name} has no Slack link, and the shop has no Slack channel for Sous Chef.`
          : "Nobody was asked yet: the message did not go out. The next upload of the file asks again.",
      payrollTitle: "Wages",
      payrollBody:
        "Upload the totals of each pay run from the payroll program. Each run posts one entry: 給料手当, 預り金 and the net pay. Pantry calculates no pay.",
      payrollFrom: "Net pay from",
      payrollUnpaid: "Not paid yet (未払金)",
      payrollUpload: "Upload a payroll file",
      payrollPosted: (posted: number, inBooks: number) =>
        [
          posted === 1 ? "1 pay run posted." : `${posted} pay runs posted.`,
          inBooks === 0
            ? null
            : inBooks === 1
              ? "1 was in the books already."
              : `${inBooks} were in the books already.`,
        ]
          .filter((each) => each !== null)
          .join(" "),
      failed: {
        statement_encoding_unknown:
          "Pantry cannot read this file. Save it as CSV in UTF-8 or Shift_JIS.",
        statement_no_balance:
          "This file has no balance column. A bank file needs the balance after each line.",
        statement_lines_invalid:
          "This file does not fit the account: a balance does not follow from the line before it, or the first new line does not continue from the last balance in the books.",
        statement_file_empty: "This file has no line with a date.",
        statement_amount_invalid:
          "A line of this file has an amount that is not a number.",
        payroll_unbalanced:
          "A pay run does not add up: the gross must equal the tax, the social insurance, the resident tax and the net pay.",
        payroll_columns_unknown:
          "Pantry did not find the columns of this payroll file: the pay date, the gross wages and the net pay.",
        books_holder_unknown:
          "This person cannot hold a card. Choose an operator, an admin or the owner.",
      } as Readonly<Record<string, string>>,
    },
    archive: {
      title: "The books of this shop",
      intro:
        "The books and their documents are records that the law keeps for up to 10 years. Download each month before you delete the organisation. After the delete, Pantry keeps no copy.",
      archiveFirst:
        "Archive the organisation first. Then download each month here and answer.",
      months: "Months of the books",
      entries: (count: number) =>
        count === 1 ? "1 entry" : `${count} entries`,
      download: "Download",
      downloadMonth: (month: string) => `Download ${month}`,
      list: "Download the list of months",
      listFile: "books-months.csv",
      listHeader: ["Month", "State", "Entries", "Closed at", "File"],
      state: { open: "Open", closing: "Closing", closed: "Closed" },
      answer: "When you have the files, answer:",
      downloaded: "I downloaded the archive",
      keptElsewhere: "The shop keeps its records elsewhere",
      answered: {
        downloaded:
          "You downloaded the archive. You can delete the organisation.",
        kept_elsewhere:
          "The shop keeps its records elsewhere. You can delete the organisation.",
      },
      loading: "Loading the books",
      failed: "The books could not be read. Try again.",
    },
    journal: {
      label: (month: string) => `Journal (仕訳帳), ${month}`,
      search: "Search the journal",
      showReversed: "Show reversed entries",
      date: "Date",
      number: "No.",
      memo: "Memo",
      account: "Account · sub-account",
      tax: "Tax",
      debit: "Debit",
      credit: "Credit",
      entries: (count: number) =>
        count === 1 ? "1 entry" : `${count} entries`,
      hint: "Double-click a cell of an entry to edit it. Pantry keeps the old entry and posts the correction.",
      empty: "No entries in this month.",
      noMatch: "No entry matches.",
      reversal: "Reversal",
      reversed: "Reversed",
      corrected: "Corrected",
      newRow: "New entry",
      edited: "Edited · not saved",
      edit: "Edit",
      reverse: "Reverse…",
      by: {
        person: "posted by a person",
        agent: "posted by Sous Chef",
        app: "posted by Pantry",
      },
      sources: {
        manual: "Manual entry",
        opening: "Opening balances",
        receipt: "Receipt",
      } as Readonly<Record<string, string>>,
      otherSource: "From the shop",
      addLine: "Add a line",
      totals: (debit: string, credit: string) =>
        `Debits ${debit}, credits ${credit}.`,
      balanced: "The debits and the credits agree.",
      unbalanced: (difference: string) =>
        `The debits and the credits differ by ${difference}.`,
      discard: "Discard",
      post: "Post the entry",
      posting: "Posting…",
      correctionReason: "Why does the entry change?",
      save: "Save changes",
      saving: "Saving…",
      correctionNote:
        "You edit a posted entry. Pantry keeps the old entry: it posts a reversal and this corrected entry.",
      reverseReason: "Why is the entry reversed?",
      reverseNote:
        "The books get a new entry with each line on the other side. This entry stays.",
      confirmReverse: "Reverse the entry",
      reversing: "Reversing…",
      cancel: "Cancel",
      posted: "The entry is in the books.",
      saved: "The correction is in the books.",
      reversedNotice: "The reversal is in the books.",
      waits: "Waits",
      waitingCount: (count: number) =>
        count === 1 ? "1 row waits for you" : `${count} rows wait for you`,
      waitingRow: (what: string) => `Waits · ${what}`,
      waitingNote: (source: string, by: string) =>
        `${source}, added ${by}. Not posted yet.`,
      addedBy: {
        person: "by a person",
        agent: "by Sous Chef",
        app: "by Pantry",
      },
      fillIn:
        "Fill in the memo, the account, the tax and the amounts, then confirm.",
      readReceipt: "Sous Chef read the receipt. Look at it, then confirm.",
      /** Between two sentences of the reason of a row. */
      sentenceGap: " ",
      /** Each check of a read receipt, with the T-number that it read. */
      readChecks: {
        tax: () => "The tax of a rate was not read.",
        amounts: () =>
          "The tax on the receipt does not fit the amount, or the lines do not add up to the total.",
        date: () => "The date is after today or more than 60 days ago.",
        duplicate: () =>
          "Another entry or row has the same shop, date and total.",
        registration_digit: (number: string) =>
          `The T-number ${number} fails the check digit of a corporate number. Compare it with the receipt.`,
        registration_new: (number: string) =>
          `The T-number ${number} is new for this shop. Compare it with the receipt.`,
        registration_changed: (number: string) =>
          `The earlier entries of this shop have another T-number than ${number}. Compare it with the receipt.`,
        registration_missing: () =>
          "No T-number was read, but the earlier entries of this shop have one. Look for it on the receipt.",
      } satisfies Readonly<
        Record<BooksReceiptCheck, (registrationNumber: string) => string>
      >,
      closedDay:
        "Pantry did not post this closed day. Check the lines, then confirm.",
      dayChecks: {
        rate: "A sale is not at 8% or 10%.",
        refund_rate:
          "A refund is of an order with two tax rates. Choose its rate.",
        charge:
          "The day has a service fee, a tip or a rounding. Choose its account.",
        capture_time:
          "A payment has no time of payment. Its order is not in the lines.",
        payment_kind:
          "A payment is of an unknown kind. Its order is not in the lines.",
        paid_across_days:
          "An order was paid on two days. It is not in the lines.",
        order_totals:
          "The lines of an order do not add up to its total. It is not in the lines.",
        currency: "The day is in a currency that is not the one of the books.",
        dispute_lost: "A chargeback was lost. Choose the account of the loss.",
        capture_placed:
          "A payment with no order became an order by hand. Choose where its money goes.",
        opening_float:
          "The float at the start of the day is not the 現金 (レジ) of the books. Choose the account of the difference.",
        balance: "The debits do not equal the credits.",
        month_closed: "The month of the day is closed.",
        posting: "The books refused the entry.",
      } satisfies Readonly<Record<BooksDayCloseCheck, string>>,
      payout: "Pantry did not post this payout. Check the lines, then confirm.",
      payoutChecks: {
        payout_type:
          "The payout has an entry of a kind that the books do not know. Choose its account.",
        balance: "The entries of the payout do not add up to its amount.",
        currency:
          "The payout is in a currency that is not the one of the books.",
        month_closed: "The month of the payout is closed.",
        posting: "The books refused the entry.",
      } satisfies Readonly<Record<BooksPayoutCheck, string>>,
      statementLine:
        "A line of a bank or card statement has no entry. Add its receipt, or answer No receipt on the Close sheet; or choose the account and confirm.",
      statementChecks: {
        provider_fee:
          "A payout of KOMOJU or GMO: enter the fee of the provider's statement on the Close sheet.",
      } satisfies Readonly<Record<BooksStatementCheck, string>>,
      unlinkedSender: (sender: string) =>
        `The bill came by mail from ${sender}, and nobody linked this sender to the supplier. Check in the document that the bill is from this supplier.`,
      supplierCheck: (supplier: string) =>
        `I checked that the bill is from ${supplier}`,
      truncated:
        "This month has more than 5,000 entries. The journal shows the first 5,000.",
      showDocument: "Show the document",
      documentOf: (what: string) => `Show the document of ${what}`,
      confirm: "Confirm",
      confirming: "Confirming…",
      notForShop: "Not for the shop",
      notForShopReason: "Not for the shop",
      confirmed: "The row is in the books.",
      setAside: "The row is set aside. Its file stays in the books.",
    },
    openBills: {
      title: "Bills to pay (買掛金)",
      detail:
        "The bills of each supplier that the books have and that are not paid yet. Pay records the payment and clears the bills.",
      empty: "No bill waits for a payment.",
      supplier: "Supplier",
      bills: "Bills",
      billCount: (count: number) => (count === 1 ? "1 bill" : `${count} bills`),
      open: "To pay",
      date: "Date",
      memo: "Memo",
      amount: "Amount",
      pay: "Pay",
      payAll: "Pay all",
      payOf: (supplier: string) => `Pay the bills of ${supplier}`,
      drawerTitle: "Pay bills",
      paying: (count: number, amount: string) =>
        count === 1 ? `1 bill, ${amount}` : `${count} bills, ${amount}`,
      paidOn: "Paid on",
      paidFrom: "Paid from",
      from: { drawer: "The drawer", safe: "The safe", bank: "A bank account" },
      bank: "Bank account",
      fee: "Transfer fee (振込手数料)",
      feeHint: "0 when the shop paid no fee. At most ¥1,000.",
      total: (amount: string) => `The books take ${amount} from the account.`,
      confirm: "Record the payment",
      saving: "Recording…",
      cancel: "Cancel",
      paid: "The payment is in the books, and the bills are paid.",
      truncated: "The books have more open bills than this list shows.",
    },
    accounts: {
      label: (month: string) => `Trial balance (残高試算表), ${month}`,
      account: "Account",
      opening: "Opening",
      debit: "Debit",
      credit: "Credit",
      closing: "Closing",
      total: "Total",
      count: (count: number) =>
        count === 1 ? "1 account" : `${count} accounts`,
      agree: "The debits and the credits agree.",
      differ: "The debits and the credits differ.",
      openLedger: "Open the ledger",
      openLedgerOf: (account: string) => `Open the ledger of ${account}`,
      before: (month: string) => `The balance before ${month}`,
      empty: "No balances in this month.",
    },
    ledger: {
      back: "Back to the trial balance",
      title: (account: string, month: string) =>
        `${account} (総勘定元帳), ${month}`,
      date: "Date",
      memo: "Memo",
      balance: "Balance",
      openingRow: "Opening balance",
      closingRow: "Closing balance",
      noRows: "No lines in this month.",
    },
    band: {
      close: "Close the document",
      kinds: {
        bill: "Bill",
        receipt_photo: "Receipt photo",
        bank_file: "Bank file",
        payroll_file: "Payroll file",
        office_rule: "Office rule",
        stock_list: "Stock list",
        contract: "Contract",
        other: "File",
      },
      file: "File",
      arrived: "Arrived",
      proves: "Proves",
      entries: (count: number) =>
        count === 0
          ? "No entry yet"
          : count === 1
            ? "1 entry"
            : `${count} entries`,
      kept: "The file stays in the books unchanged.",
      original: "Original",
      paperOriginal: "The paper receipt",
      loading: "Loading the file",
      failed: "The file could not be read.",
      pdf: "The PDF of the document",
      openPdf: "Open the PDF",
      openFile: "Open the file",
      addTitle: "Add a receipt",
      addDetail: "A photo or a PDF, at most 10 MB.",
      choose: "Take a photo or choose a file",
      chooseSupplier: "Choose the supplier first.",
      addHint:
        "Lay the receipt flat and take all of it. Sous Chef reads a photo and fills in its row in this journal.",
      adding: "Adding the receipt…",
      added:
        "The receipt waits in the journal. Fill in its row and confirm it.",
      addedRead:
        "The receipt waits in the journal. Sous Chef reads it and fills in its row. A small receipt from a known shop posts by itself.",
      postsByItself: "Posts by itself",
      limitNever: "Never",
      limitUnder: (amount: string) => `Under ${amount}`,
      limitNote:
        "A receipt from a shop of earlier entries, when you say who paid.",
      inBooks: "This file is already in the books.",
    },
    receipt: {
      whoPaid: "Who paid",
      card: "Card",
      paidBy: {
        drawer: "From the drawer",
        card: "Shop card",
        me: "I paid",
        on_account: "Bill, pay later",
      },
      paidByNote: {
        drawer: "It clears the cash paid from the drawer.",
        card: "The card bill of the shop pays it.",
        me: "The shop owes you this amount.",
        on_account: "The shop owes the supplier this bill until it pays.",
      },
      supplier: "Supplier",
      supplierNone: "Add the supplier on the Suppliers page first.",
      suppliersReading: "Reading the suppliers…",
      suppliersFailed:
        "The suppliers could not be read. Close the band and try again.",
      lots: "Lots that this bill pays for",
      lotsNote:
        "Give each lot its part of the bill with tax. Costs & margins then uses it.",
      lotPart: (lot: string) => `Part of the bill for ${lot}`,
      noReceipt: "I have no receipt",
      noReceiptTitle: "No receipt",
      noReceiptDetail:
        "A lost receipt does not cost the shop its expense. Give the payee and the purpose, and the expense goes into the books.",
      date: "Date",
      payee: "Paid to",
      payeeHint: "A shop or a person",
      purpose: "For what",
      purposeHint: "Milk for the café",
      amount: "Amount with tax",
      account: "Account",
      post: "Post the expense",
      posting: "Posting…",
      posted: "The expense is in the books.",
      haveReceipt: "I have the receipt",
    },
    documents: {
      title: "Documents",
      search: "Search the documents",
      from: "From",
      toDate: "To",
      to: "to",
      minAmount: "From ¥",
      maxAmount: "To ¥",
      counterparty: "Counterparty",
      counterpartyHint: "A supplier or a shop",
      clear: "Clear",
      loading: "Loading the documents",
      date: "Date",
      kind: "Kind",
      amount: "Amount",
      file: "File",
      arrived: "Arrived",
      entries: "Entries",
      none: "No documents yet",
      noneDetail:
        "Each bill and receipt of the shop is kept here for 10 years, with the entry that it proves.",
      noMatch: "No document matches",
      noMatchDetail: "Change the dates, the amounts or the counterparty.",
      count: (count: number) =>
        count === 1 ? "1 document" : `${count} documents`,
      truncated: "The first 500 show. Narrow the search.",
    },
    fixed: {
      title: "Fixed entries",
      detail:
        "Contracts that the books post each month: rent, insurance, subscriptions and loans. Post the fixed entries puts a month that has ended in the books.",
      empty: "No fixed entry yet.",
      add: "Add a fixed entry",
      drawerTitle: "Add a fixed entry",
      kind: "Kind",
      kinds: {
        rent: "Rent",
        insurance: "Insurance",
        subscription: "Subscription",
        loan: "Loan",
      },
      kindDetail: {
        rent: "地代家賃, paid from the bank, with 10% consumption tax.",
        insurance: "保険料, paid from the bank, with no consumption tax.",
        subscription:
          "通信費, such as a phone line or a software plan, paid from the bank, with 10% consumption tax.",
        loan: "Each payment of the bank's repayment schedule (返済予定表) splits into 借入金 and 支払利息.",
      },
      memo: "Name",
      memoHint: "Rent of the shop",
      counterparty: "Paid to",
      counterpartyHint: "The landlord, the insurer or the bank",
      registrationNumber: "T-number",
      amount: "Amount each month, with tax",
      day: "Day of the month",
      firstMonth: "First month",
      endMonth: "Last month",
      noEnd: "No end",
      contract: "Contract file (PDF or photo)",
      schedule: "Repayment schedule (CSV)",
      scheduleHint:
        "One row for each payment: the date, the principal, the interest and the balance after it.",
      scheduleRows: (count: number) =>
        count === 1 ? "1 payment" : `${count} payments`,
      cancel: "Cancel",
      save: "Add the fixed entry",
      saving: "Adding…",
      added:
        "The fixed entry is in the books. It posts with each month that has ended.",
      columns: {
        name: "Name",
        account: "Account",
        amount: "Amount",
        day: "Day",
        months: "Months",
        state: "State",
      },
      fromTo: (from: string, to: string | null) =>
        to === null ? `From ${from}` : `${from} to ${to}`,
      schedulePayments: (count: number) =>
        count === 1 ? "1 payment" : `${count} payments`,
      active: "Active",
      ended: "Ended",
      end: "End",
      endFrom: "Ends from",
      confirmEnd: "End the contract",
      ending: "Ending…",
      endedNotice: "The contract posts nothing from that month on.",
    },
    officeRule: {
      without:
        "A receipt photo stays the original when you add it within about 7 business days of its date. Later, it is a copy, and you keep the paper. An office rule gives about 2 months more.",
      with: (day: string) =>
        `Office rule from ${day}: a receipt photo stays the original when you add it within about 2 months and then 7 business days of its date.`,
      show: "Show the rule",
      adopt: "Adopt an office rule",
      revise: "Change the names",
      title: "Office rule for receipt photos",
      detail:
        "The tax office gives a receipt photo the business cycle (about 2 months) and then about 7 business days only when the shop has a written rule. The rule names who takes the photos and who checks them. In a shop of one person, both are you. The rule counts from today; it does not reach back.",
      reviseDetail:
        "A new version of the rule keeps its first day. Change it when the people change.",
      fields: {
        business: "Business name",
        manager: "Checks each photo (管理責任者)",
        operator: "Takes the photos (作業担当者)",
      },
      hints: {
        business: "The name of the company or the shop",
        manager: "A full name",
        operator: "A full name",
      },
      blank: "＿＿＿＿",
      textLabel: "The rule, as the books keep it",
      cancel: "Cancel",
      confirm: "Adopt the rule",
      keep: "Keep the new version",
      adopting: "Keeping the rule…",
    },
    register: {
      button: "Add a receipt",
      title: "Add a receipt",
      hint: "Lay the receipt flat and take all of it.",
      waits:
        "The receipt waits for an admin in the Books. You need to do nothing more.",
      another: "Add another receipt",
      done: "Done",
    },
    lines: {
      account: "Account",
      chooseAccount: "Choose an account",
      searchAccounts: "Search the accounts",
      noAccount: "No account matches.",
      subAccount: "Sub-account",
      none: "None",
      remove: "Remove the line",
      tax: "Tax",
      taxFromAccount: "From the account",
      noTax: "No tax",
      taxOfAccount: (tax: string) => `${tax} · default`,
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
      entry_already_replaced:
        "この仕訳はすでに訂正されています。何も変わっていません。",
      entry_is_reversal:
        "この仕訳は取消の仕訳なので、変更できません。新しい仕訳を記帳してください。",
      books_already_set_up:
        "帳簿はすでに始まっています。何も変わっていません。",
      draft_not_waiting:
        "この行はもう確認待ちではありません。誰かが確認したか、除外しました。何も変わっていません。",
      decision_stale:
        "この行は表示した後に変わりました。もう一度見てから確認してください。",
      receipt_already_added:
        "このファイルはすでに帳簿にあります。何も変わっていません。",
      books_receipt_invalid:
        "写真（JPEG、PNG、WebP）または PDF で、10 MB までのファイルを使えます。何も追加していません。",
      document_not_found: "そのファイルは帳簿にありません。",
      stock_month_not_ended:
        "その月はまだ終わっていません。月末の後に棚卸を記帳してください。",
      stock_later_month_posted:
        "後の月の棚卸がすでに記帳されています。何も記帳していません。",
      books_account_missing:
        "帳簿の勘定科目表に、必要な科目がありません。何も変わっていません。",
      books_schedule_invalid:
        "返済予定表が合いません。各行に日付、元金、利息、返済後の残高が必要で、元金の合計が残高の減少と一致する必要があります。何も追加していません。",
      fixed_entry_posted:
        "その月以降に、この契約の仕訳があります。先にその仕訳を取り消すか、より後の月から終了してください。",
      fixed_entry_ended:
        "この契約はすでに終了しています。何も変わっていません。",
      period_not_ended:
        "この月はまだ終わっていません。月末の後に定期仕訳を記帳してください。",
      books_bill_not_open:
        "この請求書は支払済みか、帳簿にありません。記帳されていません。",
      books_supplier_unchecked:
        "この請求書の送信者は仕入先に紐付いていません。書類で仕入先を確認し、チェックを入れてから確認してください。記帳されていません。",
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
      submit: "帳簿を始める",
      submitting: "準備しています…",
    },
    workbook: {
      sheets: "帳簿のシート",
      journal: "仕訳帳",
      accounts: "勘定科目",
      documents: "書類",
      close: "月締め",
      month: "月",
      before: "前の月",
      after: "次の月",
      open: "記帳中",
      ended: "記帳中・月は終わりました",
      closing: "締め処理中",
      closed: "締め済み",
      newEntry: "新しい仕訳",
      addReceipt: "領収書を追加",
      bar: "選んだセル",
      download: "この月をダウンロード",
      downloadTitle:
        "この月のZIPファイル：仕訳帳、残高試算表、書類、廃棄の一覧、棚卸表",
      postPayouts: "入金を記帳",
      postingPayouts: "記帳中…",
      postPayoutsTitle:
        "この月に銀行に届いた Square の入金を帳簿に入れます：銀行の入金、Square の手数料、入金の対象のカード売上",
      payoutsPosted: (result: BooksPayoutsResult) =>
        [
          result.posted === 0
            ? null
            : `${result.posted}件の入金を記帳しました。`,
          result.waiting === 0
            ? null
            : `${result.waiting}件の入金が仕訳帳で確認を待っています。`,
          result.inBooks === 0
            ? null
            : `${result.inBooks}件の入金はすでに帳簿にあります。`,
          result.unread === 0
            ? null
            : `まだ読んでいない入金が${result.unread}件あります。もう一度記帳すると残りを読みます。`,
        ]
          .filter((each) => each !== null)
          .join("") || "この月に銀行に届いた Square の入金はありません。",
      postStock: "月末の棚卸を記帳",
      postingStock: "棚卸を記帳しています…",
      postStockTitle:
        "月末の在庫を最終仕入原価で評価し、棚卸表を保存して仕訳を記帳します",
      stockPosted: (month: string) => `${month}末の棚卸高を記帳しました。`,
      postFixed: "定期仕訳を記帳",
      postFixedTitle:
        "この月の家賃、保険料、サブスクリプション、借入金の返済を、契約ごとに1件の仕訳で帳簿に入れます",
      fixedPosted: (result: BooksFixedEntriesPostResult) =>
        [
          result.posted === 0
            ? null
            : `${result.posted}件の定期仕訳を記帳しました。`,
          result.inBooks === 0
            ? null
            : `${result.inBooks}件はすでに帳簿にあります。`,
        ]
          .filter((each) => each !== null)
          .join("") || "この月に記帳する契約はありません。",
    },
    close: {
      notEnded: (month: string) => `${month}はまだ終わっていません`,
      notEndedBody: (month: string, from: string) =>
        `月は最終日の後に締めます。${month}は${from}から締められます。それより前の月がすべて締め済みであることが必要です。会計パックは月を締めると用意されます。`,
      titles: {
        earlier: "前の月が締め済み",
        opening: "帳簿に開始仕訳がある",
        days: "売上のある日に閉店処理がある",
        day_entries: "閉店処理をした日が帳簿にある",
        nothing_waits: "仕訳帳に確認待ちがない",
        drawer: "現金（レジ）がつり銭と同じ",
        safe: "現金（金庫）が金庫の現金と同じ",
        bank: "各銀行口座が明細と同じ",
        cards: "各カードが明細と同じ",
      },
      earlierOk: "前の月はすべて締め済みです。",
      earlierFail: (month: string) => `先に${month}を締めてください。`,
      openingOk: (date: string, total: string) =>
        `${date}、貸借それぞれ${total}。`,
      openingFail: "帳簿に開始仕訳がありません。",
      daysOk: (count: number) =>
        count === 0
          ? "この月に閉店処理をした日はありません。"
          : `閉店処理をした日は${count}日です。`,
      daysFail: (dates: string) =>
        `${dates}に閉店処理のない売上があります。閉店処理はその日にしかできないため、その売上は次に閉店処理をする日に入ります。`,
      entriesOk: (count: number, dates: string) =>
        count === 0
          ? "閉店処理をした日はすべて仕訳があります。"
          : `${dates}の仕訳がありません。締めで記帳します。`,
      entriesFail: (dates: string) =>
        `${dates}は自動で記帳できません。仕訳帳で人の確認を待っています。`,
      waitingOk: "確認待ちは0行です。",
      waitingFail: (count: number) =>
        `確認待ちが${count}行あります。仕訳帳で確定するか、対象外にしてください。`,
      showJournal: "表示",
      drawerOk: (amount: string, date: string) =>
        `${amount}。${date}の閉店処理の翌日のつり銭です。`,
      drawerFail: (books: string, float: string, date: string) =>
        `帳簿は${books}です。${date}の閉店処理の翌日のつり銭は${float}です。`,
      drawerTodo: (books: string) =>
        `この月に閉店処理がありません。帳簿は${books}です。`,
      safeTodo: (books: string) =>
        `帳簿は${books}です。金庫の現金を数えて入力してください。`,
      safeOk: (counted: string) => `数えた額は${counted}。帳簿と同じです。`,
      safePosted: (counted: string, difference: string) =>
        `数えた額は${counted}。差額の${difference}を締めで現金過不足に記帳します。`,
      safeFail: (
        counted: string,
        books: string,
        difference: string,
        short: boolean,
      ) =>
        `数えた額は${counted}、帳簿は${books}です。${difference}${short ? "足りません" : "多いです"}。もう一度数えるか、差額を現金過不足に記帳してください。`,
      statementNone: (kind: "bank" | "cards") =>
        kind === "bank"
          ? "銀行口座がまだありません。お店の銀行口座を追加すると、明細と照合します。"
          : "カードがまだありません。お店のカードを追加すると、明細と照合します。",
      statementTodo: (month: string) =>
        `${month}の明細がまだありません。銀行またはカードのCSVファイルをアップロードしてください。`,
      statementOk: (amount: string, date: string) =>
        `${date}に${amount}。帳簿と明細が同じです。`,
      statementFail: (books: string, statement: string, date: string) =>
        `帳簿は${books}です。明細は${date}に${statement}です。`,
      statementTitle: (name: string) => `${name}が明細と同じ`,
      countLabel: "金庫で数えた現金",
      countPlaceholder: "数えた額",
      postDifference: "差額を現金過不足に記帳する",
      posts: (count: number) => `締めで${count}件の仕訳を記帳します`,
      postsNone: "締めで記帳する仕訳はありません。",
      columns: { date: "日付", entry: "仕訳", amount: "金額" },
      atClose: "締めのときに確定",
      never: "締めた月は二度と開きません。",
      closeLabel: (month: string) => `${month}を締める…`,
      question: (month: string) => `${month}を締めますか？`,
      consequence:
        "締めた月は二度と開きません。後の変更は、最初の開いている月に新しい仕訳として入ります。",
      confirm: "月を締める",
      closing: "締めています…",
      refused: (month: string, count: number) =>
        `${month}は締められていません。${count}件の確認が通りません。帳簿は何も変わっていません。`,
      closedNotice: (month: string) =>
        `${month}を締めました。会計パックが用意できています。`,
      closedOn: (date: string) =>
        `${date}に締めました。この月には新しい仕訳は入りません。後の変更は最初の開いている月に入ります。`,
      proofTitle: "締めの証拠",
      proofColumns: { account: "勘定科目", amount: "帳簿", basis: "証拠" },
      basis: {
        next_float: "最後の閉店処理の翌日のつり銭",
        counted: "金庫で数えた額",
        statement: "明細の締めの残高",
      } as Readonly<Record<string, string>>,
      packTitle: "会計パック",
      demo: "デモでは確認の内容を表示します。締めは行いません。",
    },
    statements: {
      title: "銀行とカードの明細",
      addBank: "銀行口座を追加",
      addCard: "カードを追加",
      name: "名前",
      bankHint: "みずほ銀行 普通",
      cardHint: "三井住友カード",
      closingDay: "締め日",
      closingDayHint: "15",
      add: "追加",
      adding: "追加中…",
      upload: "明細をアップロード",
      uploadAgain: "ファイルをアップロード",
      uploading: "読み込み中…",
      show: "明細の行を表示",
      hide: "明細の行を閉じる",
      columnsTitle: (file: string) => `どの列が何ですか？ ${file}`,
      columnsBody:
        "列の名前からこのファイルの列が分かりませんでした。一度だけ確認してください。次のファイルからはこの対応を使います。",
      columnsNeeds: {
        date: "日付",
        text: "摘要",
        moneyOut: "出金",
        moneyIn: "入金",
        amount: "金額（1列）",
        balance: "取引後の残高",
      },
      columnsNone: "なし",
      columnsNote:
        "残高の列で同じ内容の行を見分けるので、同じ行が2回入ることはありません。",
      columnsKeep: "この対応を保存して読み込む",
      back: "戻る",
      read: (added: number, known: number, matched: number, waiting: number) =>
        added === 0
          ? `新しい行はありません。${known}行はすべて帳簿にあります。`
          : `新しい行${added}件：${matched}件は仕訳と照合し、${waiting}件は仕訳帳で待っています。${known === 0 ? "" : `${known}件はすでに帳簿にありました。`}`,
      period: (from: string, to: string, count: number) =>
        `${from}〜${to}・${count}行`,
      noFile: "この月のファイルはまだありません。",
      columns: {
        date: "日付",
        text: "摘要",
        out: "出金",
        in: "入金",
        amount: "金額",
        balance: "残高",
        entry: "仕訳",
      },
      states: {
        matched: "帳簿にあります",
        at_close: "月次締めで計上",
        waiting: "仕訳なし：仕訳帳で待っています",
        fee: "仕訳なし：手数料を待っています",
        open: "仕訳なし",
      },
      fee: "手数料",
      feeNote: "決済会社の明細にある手数料を入力してください。",
      postFee: "計上",
      addReceipt: "領収書を追加",
      noReceipt: "領収書なし",
      closingBalance: (date: string, amount: string) =>
        `${date}の残高：${amount}`,
      holder: "カードの名義人",
      holderNone: "なし：管理者に聞く",
      holderIs: (name: string | null) =>
        name === null
          ? "カードの名義人なし：Sous Chef は管理者に聞きます"
          : `カードの名義人：${name}`,
      asked: (name: string | null, date: string) =>
        `Sous Chef が${date}に${name ?? "管理者"}に領収書をお願いしました。`,
      notAsked: (reason: "no_channel" | "not_sent", name: string | null) =>
        reason === "no_channel"
          ? name === null
            ? "誰にも聞いていません：Sous Chef の Slack チャンネルがありません。"
            : `誰にも聞いていません：${name}は Slack と連携しておらず、Sous Chef の Slack チャンネルもありません。`
          : "まだ誰にも聞いていません：メッセージが送れませんでした。次にファイルをアップロードすると、もう一度聞きます。",
      payrollTitle: "給与",
      payrollBody:
        "給与ソフトから各支給回の合計をアップロードしてください。支給回ごとに、給料手当・預り金・差引支給額の仕訳を1件計上します。給与の計算はしません。",
      payrollFrom: "差引支給額の支払元",
      payrollUnpaid: "未払い（未払金）",
      payrollUpload: "給与ファイルをアップロード",
      payrollPosted: (posted: number, inBooks: number) =>
        `${posted}件の支給回を計上しました。${inBooks === 0 ? "" : `${inBooks}件はすでに帳簿にありました。`}`,
      failed: {
        statement_encoding_unknown:
          "このファイルを読めません。UTF-8またはShift_JISのCSVで保存してください。",
        statement_no_balance:
          "このファイルには残高の列がありません。銀行のファイルには各行の後の残高が必要です。",
        statement_lines_invalid:
          "このファイルは口座と合いません。残高が前の行から続いていないか、最初の新しい行が帳簿の最後の残高から続いていません。",
        statement_file_empty: "このファイルには日付のある行がありません。",
        statement_amount_invalid: "金額が数字でない行があります。",
        payroll_unbalanced:
          "合計が合わない支給回があります。総支給額は、源泉所得税・社会保険料・住民税・差引支給額の合計と同じです。",
        payroll_columns_unknown:
          "給与ファイルの列（支給日・総支給額・差引支給額）が見つかりません。",
        books_holder_unknown:
          "この人はカードの名義人になれません。オペレーター、管理者、オーナーから選んでください。",
      } as Readonly<Record<string, string>>,
    },
    archive: {
      title: "この店の帳簿",
      intro:
        "帳簿と書類は、法律で最長10年の保存が必要な記録です。組織を削除する前に、各月をダウンロードしてください。削除の後、Pantry は写しを残しません。",
      archiveFirst:
        "先に組織をアーカイブしてください。その後、ここで各月をダウンロードして回答してください。",
      months: "帳簿の月",
      entries: (count: number) => `仕訳 ${count} 件`,
      download: "ダウンロード",
      downloadMonth: (month: string) => `${month} をダウンロード`,
      list: "月の一覧をダウンロード",
      listFile: "books-months.csv",
      listHeader: ["月", "状態", "仕訳の数", "締めた日時", "ファイル"],
      state: { open: "記帳中", closing: "締め処理中", closed: "締め済み" },
      answer: "ファイルを保存したら、回答してください：",
      downloaded: "アーカイブをダウンロードしました",
      keptElsewhere: "記録は店が別の場所で保存しています",
      answered: {
        downloaded: "アーカイブをダウンロードしました。組織を削除できます。",
        kept_elsewhere:
          "記録は店が別の場所で保存しています。組織を削除できます。",
      },
      loading: "帳簿を読み込み中",
      failed: "帳簿を読めませんでした。もう一度お試しください。",
    },
    journal: {
      label: (month: string) => `仕訳帳・${month}`,
      search: "仕訳帳を検索",
      showReversed: "取り消した仕訳も表示",
      date: "日付",
      number: "番号",
      memo: "摘要",
      account: "勘定科目・補助科目",
      tax: "税区分",
      debit: "借方",
      credit: "貸方",
      entries: (count: number) => `仕訳 ${count}件`,
      hint: "仕訳のセルをダブルクリックすると編集できます。Pantry は元の仕訳を残し、訂正を記帳します。",
      empty: "この月の仕訳はありません。",
      noMatch: "一致する仕訳はありません。",
      reversal: "取消",
      reversed: "取消済み",
      corrected: "訂正",
      newRow: "新しい仕訳",
      edited: "編集中・未保存",
      edit: "編集",
      reverse: "取り消す…",
      by: {
        person: "人が記帳",
        agent: "Sous Chef が記帳",
        app: "Pantry が記帳",
      },
      sources: {
        manual: "振替伝票",
        opening: "開始残高",
        receipt: "領収書",
      } as Readonly<Record<string, string>>,
      otherSource: "お店の記録から",
      addLine: "行を追加",
      totals: (debit: string, credit: string) =>
        `借方 ${debit}、貸方 ${credit}。`,
      balanced: "借方と貸方が一致しています。",
      unbalanced: (difference: string) =>
        `借方と貸方が ${difference} 合いません。`,
      discard: "破棄",
      post: "仕訳を記帳する",
      posting: "記帳しています…",
      correctionReason: "変更する理由",
      save: "変更を保存",
      saving: "保存しています…",
      correctionNote:
        "記帳済みの仕訳を編集しています。Pantry は元の仕訳を残し、取消の仕訳とこの訂正した仕訳を記帳します。",
      reverseReason: "取り消す理由",
      reverseNote:
        "貸借を逆にした新しい仕訳が帳簿に入ります。この仕訳は残ります。",
      confirmReverse: "仕訳を取り消す",
      reversing: "取り消しています…",
      cancel: "やめる",
      posted: "仕訳を帳簿に記帳しました。",
      saved: "訂正を帳簿に記帳しました。",
      reversedNotice: "取消を帳簿に記帳しました。",
      waits: "確認待ち",
      waitingCount: (count: number) => `確認待ち ${count}件`,
      waitingRow: (what: string) => `確認待ち・${what}`,
      waitingNote: (source: string, by: string) =>
        `${source}、${by}追加。まだ記帳していません。`,
      addedBy: {
        person: "人が",
        agent: "Sous Chef が",
        app: "Pantry が",
      },
      fillIn: "摘要、勘定科目、税区分、金額を入力してから確認してください。",
      readReceipt:
        "Sous Chef がレシートを読み取りました。内容を見てから確認してください。",
      sentenceGap: "",
      readChecks: {
        tax: () => "税率ごとの消費税額を読み取れませんでした。",
        amounts: () =>
          "レシートの消費税額が金額と合わないか、明細の合計が総額と合いません。",
        date: () => "日付が今日より後か、60日より前です。",
        duplicate: () =>
          "取引先・日付・総額が同じ仕訳または確認待ちの行がほかにあります。",
        registration_digit: (number: string) =>
          `登録番号 ${number} は法人番号の検査用数字と合いません。レシートと照らし合わせてください。`,
        registration_new: (number: string) =>
          `登録番号 ${number} はこの取引先で初めてです。レシートと照らし合わせてください。`,
        registration_changed: (number: string) =>
          `この取引先の以前の仕訳には ${number} と違う登録番号があります。レシートと照らし合わせてください。`,
        registration_missing: () =>
          "登録番号を読み取れませんでしたが、この取引先の以前の仕訳には登録番号があります。レシートで確認してください。",
      } satisfies Readonly<
        Record<BooksReceiptCheck, (registrationNumber: string) => string>
      >,
      closedDay:
        "Pantry はこの締めた日を記帳しませんでした。明細を見てから確認してください。",
      dayChecks: {
        rate: "税率が8%でも10%でもない売上があります。",
        refund_rate:
          "税率が二つある注文の返金があります。その税率を選んでください。",
        charge:
          "サービス料、チップ、または端数調整があります。勘定科目を選んでください。",
        capture_time:
          "支払時刻のない支払いがあります。その注文は明細に入っていません。",
        payment_kind:
          "種類の分からない支払いがあります。その注文は明細に入っていません。",
        paid_across_days:
          "二日にわたって支払われた注文があります。その注文は明細に入っていません。",
        order_totals:
          "明細の合計が総額と合わない注文があります。その注文は明細に入っていません。",
        currency: "帳簿と違う通貨の日です。",
        dispute_lost:
          "チャージバックで負けました。損失の勘定科目を選んでください。",
        capture_placed:
          "注文のない支払いが手で注文になりました。そのお金の行き先を選んでください。",
        opening_float:
          "その日の開始時の釣銭が、帳簿の現金 (レジ) と合いません。差額の勘定科目を選んでください。",
        balance: "借方と貸方の合計が合いません。",
        month_closed: "この日の月は締められています。",
        posting: "帳簿がこの仕訳を受け付けませんでした。",
      } satisfies Readonly<Record<BooksDayCloseCheck, string>>,
      payout:
        "Pantry はこの入金を記帳しませんでした。明細を見てから確認してください。",
      payoutChecks: {
        payout_type:
          "帳簿の知らない種類の明細が入金にあります。その勘定科目を選んでください。",
        balance: "入金の明細の合計が入金額と合いません。",
        currency: "帳簿と違う通貨の入金です。",
        month_closed: "この入金の月は締められています。",
        posting: "帳簿がこの仕訳を受け付けませんでした。",
      } satisfies Readonly<Record<BooksPayoutCheck, string>>,
      statementLine:
        "銀行またはカードの明細の行に仕訳がありません。締めのシートで領収書を追加するか「領収書なし」と答えてください。または勘定科目を選んで確認してください。",
      statementChecks: {
        provider_fee:
          "KOMOJUまたはGMOの入金です。締めのシートで決済会社の明細の手数料を入力してください。",
      } satisfies Readonly<Record<BooksStatementCheck, string>>,
      unlinkedSender: (sender: string) =>
        `この請求書は ${sender} からメールで届きました。この送信者は仕入先に紐付いていません。書類を見て、この仕入先の請求書か確認してください。`,
      supplierCheck: (supplier: string) =>
        `${supplier}の請求書であることを確認しました`,
      truncated:
        "この月の仕訳は5,000件を超えています。仕訳帳には最初の5,000件を表示しています。",
      showDocument: "書類を表示",
      documentOf: (what: string) => `${what}の書類を表示`,
      confirm: "確認",
      confirming: "確認しています…",
      notForShop: "店の取引ではない",
      notForShopReason: "店の取引ではない",
      confirmed: "この行を帳簿に記帳しました。",
      setAside: "この行を除外しました。ファイルは帳簿に残ります。",
    },
    openBills: {
      title: "支払う請求書（買掛金）",
      detail:
        "帳簿にある仕入先の請求書のうち、まだ支払っていないものです。「支払う」で支払を記帳し、請求書を消し込みます。",
      empty: "支払を待つ請求書はありません。",
      supplier: "仕入先",
      bills: "請求書",
      billCount: (count: number) => `${count}件`,
      open: "未払額",
      date: "日付",
      memo: "摘要",
      amount: "金額",
      pay: "支払う",
      payAll: "すべて支払う",
      payOf: (supplier: string) => `${supplier}の請求書を支払う`,
      drawerTitle: "請求書の支払",
      paying: (count: number, amount: string) => `${count}件・${amount}`,
      paidOn: "支払日",
      paidFrom: "支払元",
      from: { drawer: "レジ", safe: "金庫", bank: "銀行口座" },
      bank: "銀行口座",
      fee: "振込手数料",
      feeHint: "手数料がない場合は0。上限は1,000円です。",
      total: (amount: string) => `口座から${amount}を記帳します。`,
      confirm: "支払を記帳",
      saving: "記帳しています…",
      cancel: "キャンセル",
      paid: "支払を記帳し、請求書を支払済みにしました。",
      truncated: "この一覧より多くの未払の請求書が帳簿にあります。",
    },
    accounts: {
      label: (month: string) => `残高試算表・${month}`,
      account: "勘定科目",
      opening: "前月繰越",
      debit: "借方",
      credit: "貸方",
      closing: "残高",
      total: "合計",
      count: (count: number) => `勘定科目 ${count}件`,
      agree: "借方と貸方が一致しています。",
      differ: "借方と貸方が一致しません。",
      openLedger: "元帳を開く",
      openLedgerOf: (account: string) => `${account}の元帳を開く`,
      before: (month: string) => `${month}より前の残高`,
      empty: "この月の残高はありません。",
    },
    ledger: {
      back: "残高試算表に戻る",
      title: (account: string, month: string) =>
        `${account}（総勘定元帳）・${month}`,
      date: "日付",
      memo: "摘要",
      balance: "残高",
      openingRow: "前月繰越",
      closingRow: "次月繰越",
      noRows: "この月の明細はありません。",
    },
    band: {
      close: "書類を閉じる",
      kinds: {
        bill: "請求書",
        receipt_photo: "領収書の写真",
        bank_file: "銀行の明細ファイル",
        payroll_file: "給与のファイル",
        office_rule: "事務処理規程",
        stock_list: "棚卸表",
        contract: "契約書",
        other: "ファイル",
      },
      file: "ファイル",
      arrived: "受領",
      proves: "証憑となる仕訳",
      entries: (count: number) =>
        count === 0 ? "まだ仕訳はありません" : `仕訳 ${count}件`,
      kept: "ファイルは変更されずに帳簿に残ります。",
      original: "原本",
      paperOriginal: "紙の領収書",
      loading: "ファイルを読み込んでいます",
      failed: "ファイルを読み込めませんでした。",
      pdf: "書類の PDF",
      openPdf: "PDF を開く",
      openFile: "ファイルを開く",
      addTitle: "領収書を追加",
      addDetail: "写真または PDF、10 MB まで。",
      choose: "写真を撮るか、ファイルを選ぶ",
      chooseSupplier: "先に仕入先を選んでください。",
      addHint:
        "領収書を平らに置き、全体を写してください。写真は Sous Chef が読み、この仕訳帳の行に入力します。",
      adding: "領収書を追加しています…",
      added: "領収書は仕訳帳で確認待ちです。行を入力して確認してください。",
      addedRead:
        "領収書は仕訳帳で確認待ちです。Sous Chef が読んで行に入力します。知っている店の少額の領収書は自動で記帳されます。",
      postsByItself: "自動で記帳",
      limitNever: "しない",
      limitUnder: (amount: string) => `${amount}未満`,
      limitNote: "以前の仕訳にある店の領収書で、支払った人を選んだとき。",
      inBooks: "このファイルはすでに帳簿にあります。",
    },
    receipt: {
      whoPaid: "支払った人",
      card: "カード",
      paidBy: {
        drawer: "レジから",
        card: "店のカード",
        me: "自分で払った",
        on_account: "請求書（後払い）",
      },
      paidByNote: {
        drawer: "レジから支払った現金を精算します。",
        card: "店のカードの請求で支払います。",
        me: "店があなたにこの金額を返します。",
        on_account: "支払うまで、店は仕入先にこの金額を払う必要があります。",
      },
      supplier: "仕入先",
      supplierNone: "先に仕入先ページで仕入先を追加してください。",
      suppliersReading: "仕入先を読み込んでいます…",
      suppliersFailed:
        "仕入先を読み込めませんでした。この欄を閉じて、もう一度お試しください。",
      lots: "この請求書で支払うロット",
      lotsNote:
        "各ロットに請求書の税込金額の内訳を入力します。原価と利益でその金額を使います。",
      lotPart: (lot: string) => `${lot} の請求額`,
      noReceipt: "領収書がない",
      noReceiptTitle: "領収書なし",
      noReceiptDetail:
        "領収書をなくしても、経費として計上できます。支払先と内容を入力すると、帳簿に入ります。",
      date: "日付",
      payee: "支払先",
      payeeHint: "店または人",
      purpose: "内容",
      purposeHint: "カフェ用の牛乳",
      amount: "税込金額",
      account: "勘定科目",
      post: "経費を計上",
      posting: "計上しています…",
      posted: "経費を帳簿に計上しました。",
      haveReceipt: "領収書がある",
    },
    documents: {
      title: "書類",
      search: "書類を検索",
      from: "開始日",
      toDate: "終了日",
      to: "〜",
      minAmount: "¥ 以上",
      maxAmount: "¥ 以下",
      counterparty: "取引先",
      counterpartyHint: "仕入先または店",
      clear: "クリア",
      loading: "書類を読み込んでいます",
      date: "日付",
      kind: "種類",
      amount: "金額",
      file: "ファイル",
      arrived: "受領",
      entries: "仕訳",
      none: "まだ書類はありません",
      noneDetail:
        "店の請求書と領収書は、証憑となる仕訳とともにここに10年間保存されます。",
      noMatch: "一致する書類はありません",
      noMatchDetail: "日付、金額、または取引先を変えてください。",
      count: (count: number) => `書類 ${count}件`,
      truncated: "最初の500件を表示しています。検索を絞り込んでください。",
    },
    fixed: {
      title: "定期仕訳",
      detail:
        "毎月帳簿に入る契約です。家賃、保険料、サブスクリプション、借入金。「定期仕訳を記帳」で、終わった月を帳簿に入れます。",
      empty: "定期仕訳はまだありません。",
      add: "定期仕訳を追加",
      drawerTitle: "定期仕訳を追加",
      kind: "種類",
      kinds: {
        rent: "家賃",
        insurance: "保険料",
        subscription: "サブスクリプション",
        loan: "借入金",
      },
      kindDetail: {
        rent: "地代家賃。銀行から支払い、消費税10%。",
        insurance: "保険料。銀行から支払い、消費税なし。",
        subscription:
          "通信費。電話回線やソフトのプランなど。銀行から支払い、消費税10%。",
        loan: "銀行の返済予定表の各回の返済を、借入金と支払利息に分けます。",
      },
      memo: "名前",
      memoHint: "店舗の家賃",
      counterparty: "支払先",
      counterpartyHint: "大家、保険会社、銀行",
      registrationNumber: "登録番号（T番号）",
      amount: "毎月の金額（税込）",
      day: "毎月の日",
      firstMonth: "最初の月",
      endMonth: "最後の月",
      noEnd: "終了なし",
      contract: "契約書のファイル（PDF または写真）",
      schedule: "返済予定表（CSV）",
      scheduleHint: "返済ごとに1行：日付、元金、利息、返済後の残高。",
      scheduleRows: (count: number) => `${count}回の返済`,
      cancel: "キャンセル",
      save: "定期仕訳を追加",
      saving: "追加しています…",
      added: "定期仕訳を帳簿に入れました。月が終わるごとに記帳します。",
      columns: {
        name: "名前",
        account: "勘定科目",
        amount: "金額",
        day: "日",
        months: "期間",
        state: "状態",
      },
      fromTo: (from: string, to: string | null) =>
        to === null ? `${from}から` : `${from}〜${to}`,
      schedulePayments: (count: number) => `${count}回の返済`,
      active: "有効",
      ended: "終了",
      end: "終了する",
      endFrom: "終了する月",
      confirmEnd: "契約を終了",
      ending: "終了しています…",
      endedNotice: "その月から、この契約は何も記帳しません。",
    },
    officeRule: {
      without:
        "領収書の写真は、日付からおおむね7営業日以内に追加すると原本になります。それより後は写しになり、紙を保存します。事務処理規程を定めると、さらに約2か月の猶予があります。",
      with: (day: string) =>
        `事務処理規程（${day}から）: 領収書の写真は、日付から約2か月とその後おおむね7営業日以内に追加すると原本になります。`,
      show: "規程を表示",
      adopt: "事務処理規程を定める",
      revise: "名前を変更",
      title: "スキャナ保存の事務処理規程",
      detail:
        "業務の処理サイクル（約2か月）とその後おおむね7営業日の入力期間は、書面の規程がある場合に限り認められます。規程には、写真を撮る人と確認する人を定めます。一人の店では、どちらもあなたです。規程は今日から適用され、過去にはさかのぼりません。",
      reviseDetail:
        "規程の新しい版でも、施行日は変わりません。担当者が替わったときに改定してください。",
      fields: {
        business: "事業者名",
        manager: "管理責任者（写真を確認する人）",
        operator: "作業担当者（写真を撮る人）",
      },
      hints: {
        business: "会社名または店名",
        manager: "氏名",
        operator: "氏名",
      },
      blank: "＿＿＿＿",
      textLabel: "帳簿に保存される規程",
      cancel: "キャンセル",
      confirm: "規程を定める",
      keep: "新しい版を保存",
      adopting: "規程を保存しています…",
    },
    register: {
      button: "領収書を追加",
      title: "領収書を追加",
      hint: "領収書を平らに置き、全体を写してください。",
      waits:
        "領収書は帳簿で管理者の確認を待っています。これ以上の操作は不要です。",
      another: "別の領収書を追加",
      done: "完了",
    },
    lines: {
      account: "勘定科目",
      chooseAccount: "勘定科目を選ぶ",
      searchAccounts: "勘定科目を検索",
      noAccount: "一致する勘定科目はありません。",
      subAccount: "補助科目",
      none: "なし",
      remove: "行を削除",
      tax: "税区分",
      taxFromAccount: "勘定科目から",
      noTax: "対象外",
      taxOfAccount: (tax: string) => `${tax}（既定）`,
    },
  },
});

export type BooksText = (typeof BOOKS_MESSAGES)["en"];
