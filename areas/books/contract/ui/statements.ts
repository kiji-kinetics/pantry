// The bank and card statements and the wages of the Books page (Plan 110
// phase 7, part 2): what the page and the agent send and what Books answers.
// An admin names the shop's bank accounts and cards, uploads one statement
// file of an account for a month on the Close sheet, and maps its columns
// one time when Pantry does not know them. Each line of the file matches
// the entries that it proves, or waits as a row. A payroll file posts one
// entry for each pay run.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerMonthSchema,
  ledgerStatementColumnsSchema,
} from "@kiji-kinetics/ledger-contracts";

/** The account of a bank account (普通預金) and of a card (未払金). */
export const BOOKS_STATEMENT_ACCOUNT = {
  bank: "ordinary_deposits",
  card: "other_payables",
} as const;

const kindSchema = literalUnion(["bank", "card"] as const);

/**
 * The sub-account of the shop's `number`th bank account or card, from 1:
 * `bank-1`, `card-2`. The setup names its banks in this order.
 */
export function booksStatementSubAccountCode(
  kind: Static<typeof kindSchema>,
  number: number,
): string {
  return `${kind}-${number}`;
}

/** A bank account or a card of the shop, with its sub-account. */
const booksStatementAccountSchema = StrictObject({
  accountCode: ledgerCodeSchema,
  subAccountCode: ledgerCodeSchema,
  kind: kindSchema,
  nameJa: Type.String(),
  nameEn: Type.String(),
  /** The day that a card's statement closes; null for a bank account. */
  closingDay: Type.Union([
    Type.Integer({ minimum: 1, maximum: 31 }),
    Type.Null(),
  ]),
  /** True when Books keeps the column map of the account's file. */
  hasColumns: Type.Boolean(),
  /**
   * The member who holds a card: Sous Chef asks them for the receipt of a
   * line with no entry. Null for a bank account and a card with no holder,
   * whose lines ask the admins and the owner.
   */
  holder: Type.Union([
    StrictObject({ userId: Type.String(), name: Type.String() }),
    Type.Null(),
  ]),
});
export type BooksStatementAccount = Static<typeof booksStatementAccountSchema>;

/** The payment providers whose payouts Books posts from Commerce. */
export const BOOKS_PAYOUT_PROVIDERS = ["square"] as const;
export type BooksPayoutProvider = (typeof BOOKS_PAYOUT_PROVIDERS)[number];

const booksStatementAccountsSchema = StrictObject({
  accounts: Type.Array(booksStatementAccountSchema),
  /** The members who may hold a card: an operator, an admin or the owner. */
  members: Type.Array(
    StrictObject({ userId: Type.String(), name: Type.String() }),
  ),
  /**
   * The bank account that each provider pays into, by its sub-account of
   * 普通預金. Null when the shop chose none: with one bank account, the
   * payouts go to it; with two or more, each payout waits for a person.
   */
  payoutBanks: Type.Array(
    StrictObject({
      provider: literalUnion(BOOKS_PAYOUT_PROVIDERS),
      subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
    }),
  ),
});
export type BooksStatementAccounts = Static<
  typeof booksStatementAccountsSchema
>;
export const parseBooksStatementAccounts = recordParser(
  booksStatementAccountsSchema,
  "books.statement_accounts",
);

/** A new bank account or card: its name, and the closing day of a card. */
const booksStatementAccountRequestSchema = StrictObject({
  kind: kindSchema,
  name: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
  closingDay: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
});
export type BooksStatementAccountRequest = Static<
  typeof booksStatementAccountRequestSchema
>;
export const parseBooksStatementAccountRequest = recordParser(
  booksStatementAccountRequestSchema,
  "books.statement_account_request",
);

/** The bank account of a provider's payouts, or null for none (an admin sets it). */
const booksPayoutBankRequestSchema = StrictObject({
  subAccountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});
export type BooksPayoutBankRequest = Static<
  typeof booksPayoutBankRequestSchema
>;
export const parseBooksPayoutBankRequest = recordParser(
  booksPayoutBankRequestSchema,
  "books.payout_bank_request",
);

/** The holder of a card, or null for none (an admin sets it). */
const booksCardHolderRequestSchema = StrictObject({
  userId: Type.Union([
    textLimit(Type.String({ minLength: 1, maxLength: 128 })),
    Type.Null(),
  ]),
});
export type BooksCardHolderRequest = Static<
  typeof booksCardHolderRequestSchema
>;
export const parseBooksCardHolderRequest = recordParser(
  booksCardHolderRequestSchema,
  "books.card_holder_request",
);

/**
 * Sous Chef's question for the receipt of a line that waits (phase 7):
 *   asked      the message went out; `name` is the holder of the card, or
 *              null for the admins and the owner
 *   not_asked  `no_channel`: the person has no Slack link and the shop has
 *              no operations channel; `not_sent`: the message did not go out
 *              yet, and the next upload of the file asks again. `name` is
 *              the holder, or null for the admins and the owner.
 */
const booksReceiptAskSchema = Type.Union([
  StrictObject({
    kind: Type.Literal("asked"),
    name: Type.Union([Type.String(), Type.Null()]),
    askedAt: Type.String(),
    channel: literalUnion(["direct_message", "operations"] as const),
  }),
  StrictObject({
    kind: Type.Literal("not_asked"),
    reason: literalUnion(["no_channel", "not_sent"] as const),
    name: Type.Union([Type.String(), Type.Null()]),
  }),
]);
export type BooksReceiptAsk = Static<typeof booksReceiptAskSchema>;

/**
 * The state of one statement line:
 *   matched   the entries that it proves are in the books
 *   at_close  a fixed entry of the month proves it; the month close posts it
 *   waiting   a row waits for a person: Add a receipt or No receipt
 *   fee       a payout of KOMOJU or GMO waits for the fee of its statement
 *   open      no entry and no row (a row that a person set aside)
 */
const BOOKS_STATEMENT_LINE_STATES = [
  "matched",
  "at_close",
  "waiting",
  "fee",
  "open",
] as const;

const booksStatementLineSchema = StrictObject({
  lineId: Type.String(),
  date: ledgerDateSchema,
  text: Type.String(),
  /** Above 0 when the balance grows: money in for a bank, a charge for a card. */
  amount: Type.Integer(),
  balance: Type.Integer(),
  state: literalUnion(BOOKS_STATEMENT_LINE_STATES),
  /** The entries that the line matches, with their memo. */
  entries: Type.Array(
    StrictObject({ entryId: Type.String(), memo: Type.String() }),
  ),
  draftId: Type.Union([Type.String(), Type.Null()]),
  /** The version of the line's row that waits, for its post. */
  draftVersion: Type.Union([PositiveInteger, Type.Null()]),
  /** Sous Chef's question for the receipt of a line that waits; else null. */
  ask: Type.Union([booksReceiptAskSchema, Type.Null()]),
});
export type BooksStatementLine = Static<typeof booksStatementLineSchema>;

/**
 * The statement of an account for a month: its period, its files, the
 * balance before and after it, and its lines. A month with no file has no
 * line, and its closing balance is null.
 */
const booksStatementViewSchema = StrictObject({
  account: booksStatementAccountSchema,
  month: ledgerMonthSchema,
  from: ledgerDateSchema,
  to: ledgerDateSchema,
  files: Type.Array(
    StrictObject({
      documentId: Type.String(),
      lineCount: NonNegativeInteger,
      addedCount: NonNegativeInteger,
      importedAt: Type.String(),
    }),
  ),
  openingBalance: Type.Union([Type.Integer(), Type.Null()]),
  closingBalance: Type.Union([Type.Integer(), Type.Null()]),
  lines: Type.Array(booksStatementLineSchema),
});
export type BooksStatementView = Static<typeof booksStatementViewSchema>;
export const parseBooksStatementView = recordParser(
  booksStatementViewSchema,
  "books.statement",
);

/**
 * What an upload did: `columns_needed` when Pantry does not know the
 * columns of the file (the page asks for the map one time and sends the
 * file again with it), else `read` with the count of the new lines, of the
 * lines that the books had, of the new lines that match an entry, and of
 * those that wait.
 */
const booksStatementUploadResultSchema = Type.Union([
  StrictObject({
    outcome: Type.Literal("columns_needed"),
    fileName: Type.String(),
    headers: Type.Array(Type.String(), { maxItems: 40 }),
    sample: Type.Array(Type.Array(Type.String(), { maxItems: 40 }), {
      maxItems: 5,
    }),
  }),
  StrictObject({
    outcome: Type.Literal("read"),
    added: NonNegativeInteger,
    known: NonNegativeInteger,
    matched: NonNegativeInteger,
    waiting: NonNegativeInteger,
    statement: booksStatementViewSchema,
  }),
]);
export type BooksStatementUploadResult = Static<
  typeof booksStatementUploadResultSchema
>;
export const parseBooksStatementUploadResult = recordParser(
  booksStatementUploadResultSchema,
  "books.statement_upload",
);

/** The column map that a person gives for an account's file. */
export type BooksStatementColumns = Static<typeof ledgerStatementColumnsSchema>;
export const parseBooksStatementColumns = recordParser(
  ledgerStatementColumnsSchema,
  "books.statement_columns",
);

/**
 * The names of the columns that Pantry knows, in the files of Japanese
 * banks and cards (みずほ, 三菱UFJ, 三井住友, ゆうちょ, 楽天, PayPay銀行,
 * 三井住友カード, 楽天カード, JCB) and in English.
 */
export const BOOKS_STATEMENT_HEADERS: Readonly<
  Record<keyof BooksStatementColumns, readonly string[]>
> = {
  date: [
    "日付",
    "年月日",
    "取引日",
    "お取引日",
    "取扱日付",
    "取引日付",
    "利用日",
    "ご利用日",
    "ご利用年月日",
    "利用年月日",
    "date",
  ],
  text: [
    "摘要",
    "内容",
    "お取引内容",
    "取引内容",
    "お取扱内容",
    "入出金内容",
    "利用店名",
    "ご利用店名",
    "利用店名・商品名",
    "ご利用店名・商品名",
    "ご利用先など",
    "description",
    "text",
  ],
  moneyOut: [
    "お引出し",
    "お引出",
    "お支払金額",
    "支払金額",
    "出金",
    "出金金額",
    "出金額",
    "引出額",
    "払出金額",
    "withdrawal",
    "money out",
  ],
  moneyIn: [
    "お預入れ",
    "お預入",
    "お預り金額",
    "預入金額",
    "入金",
    "入金金額",
    "入金額",
    "預入額",
    "deposit",
    "money in",
  ],
  amount: [
    "利用金額",
    "ご利用金額",
    "ご利用金額（円）",
    "利用金額（円）",
    "金額",
    "amount",
  ],
  balance: ["残高", "差引残高", "現在高", "残高（円）", "balance"],
};

/** The fee of a payout of KOMOJU or GMO, from the provider's statement. */
const booksProviderFeeRequestSchema = StrictObject({
  fee: Type.Integer({ minimum: 0, maximum: 100_000_000 }),
  /** The version of the row that the page showed. */
  version: PositiveInteger,
});
export type BooksProviderFeeRequest = Static<
  typeof booksProviderFeeRequestSchema
>;
export const parseBooksProviderFeeRequest = recordParser(
  booksProviderFeeRequestSchema,
  "books.provider_fee",
);

/** The account that pays the net wages: a bank account, or 未払金 until it is paid. */
const booksPayrollRequestSchema = StrictObject({
  paidFrom: Type.Union([
    StrictObject({
      kind: Type.Literal("bank"),
      subAccountCode: ledgerCodeSchema,
    }),
    StrictObject({ kind: Type.Literal("unpaid") }),
  ]),
});
export type BooksPayrollRequest = Static<typeof booksPayrollRequestSchema>;
export const parseBooksPayrollRequest = recordParser(
  booksPayrollRequestSchema,
  "books.payroll_request",
);

/** Each pay run of a payroll file, with its entry; a run posts one time. */
const booksPayrollResultSchema = StrictObject({
  documentId: Type.String(),
  posted: NonNegativeInteger,
  inBooks: NonNegativeInteger,
  runs: Type.Array(
    StrictObject({
      runId: Type.String(),
      payDate: ledgerDateSchema,
      gross: NonNegativeInteger,
      withheldTax: NonNegativeInteger,
      socialInsurance: NonNegativeInteger,
      residentTax: NonNegativeInteger,
      net: NonNegativeInteger,
      entryId: Type.String(),
    }),
  ),
});
export type BooksPayrollResult = Static<typeof booksPayrollResultSchema>;
export const parseBooksPayrollResult = recordParser(
  booksPayrollResultSchema,
  "books.payroll",
);
