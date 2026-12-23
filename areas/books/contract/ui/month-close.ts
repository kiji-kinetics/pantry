// The wire of the month close (Plan 110 phase 7): the checks of a month,
// the entries that its close posts, and the close itself. The Close sheet
// of the Books page, the control routes and the agent tool
// `books_month_close` share it.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerActorSchema,
  ledgerCloseProofSchema,
  ledgerCodeSchema,
  ledgerDateSchema,
  ledgerMonthSchema,
} from "@kiji-kinetics/ledger-contracts";

/**
 * The checks of a month close, in the order of the sheet:
 *   earlier        each month before it is closed
 *   opening        the books have their opening entry
 *   days           each day of the month with sales has a close
 *   day_entries    each closed day has its entry: a day with none posts now
 *   nothing_waits  no row waits in the month, and no entry of the close would wait
 *   sub_accounts   an asset or a liability with two or more sub-accounts
 *                  (現金, the bank accounts, 買掛金 …) holds no balance that
 *                  names none of them, so its sub-accounts add up to it;
 *                  only 現金 fails, another account is `todo`
 *   drawer         現金 (レジ) equals the next float of the last close of the month
 *   safe           現金 (金庫) equals the cash that the admin counts
 *   bank           each bank account equals the closing balance of its statement
 *   cards          each card equals its statement on its closing day in the month
 * The bank and the cards have one check for each account (`account`); with
 * no account named, one check that is not checked yet. The sub-accounts have
 * one check for each account with such a balance (`accountCode`), else one
 * check.
 */
const BOOKS_MONTH_CLOSE_CHECKS = [
  "earlier",
  "opening",
  "days",
  "day_entries",
  "nothing_waits",
  "sub_accounts",
  "drawer",
  "safe",
  "bank",
  "cards",
] as const;
export type BooksMonthCloseCheckCode =
  (typeof BOOKS_MONTH_CLOSE_CHECKS)[number];

/** `fail` stops the close; `todo` is not checked yet and does not stop it. */
const BOOKS_MONTH_CLOSE_CHECK_STATES = ["ok", "fail", "todo"] as const;

const amountSchema = Type.Union([Type.Integer(), Type.Null()]);

/**
 * One check with its facts. The page and the agent write the sentence from
 * them: the dates that the check names, a count, the balance of the books
 * after the close posts, and the figure that it must equal.
 */
const booksMonthCloseCheckSchema = StrictObject({
  code: literalUnion(BOOKS_MONTH_CLOSE_CHECKS),
  state: literalUnion(BOOKS_MONTH_CLOSE_CHECK_STATES),
  dates: Type.Array(ledgerDateSchema, { maxItems: 62 }),
  /** The month that the check names, such as the first month that is open. */
  month: Type.Union([ledgerMonthSchema, Type.Null()]),
  count: Type.Union([NonNegativeInteger, Type.Null()]),
  books: amountSchema,
  expected: amountSchema,
  /** The bank account or the card of a statement check; else null. */
  account: Type.Union([
    StrictObject({
      subAccountCode: ledgerCodeSchema,
      nameJa: Type.String(),
      nameEn: Type.String(),
    }),
    Type.Null(),
  ]),
  /** The account of a sub-account check that fails; else null. */
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});
export type BooksMonthCloseCheck = Static<typeof booksMonthCloseCheckSchema>;

/** The kinds of the entries that the close posts. */
const BOOKS_MONTH_CLOSE_POSTS = [
  "day",
  "payout",
  "fixed_entry",
  "write_off",
  "year_tax",
  "stock",
  "safe_difference",
  "cash_over_short",
] as const;

/** One entry that the close posts; the amount is null when the close reads it then. */
const booksMonthClosePostSchema = StrictObject({
  kind: literalUnion(BOOKS_MONTH_CLOSE_POSTS),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ maxLength: 200 })),
  amount: Type.Union([NonNegativeInteger, Type.Null()]),
});
export type BooksMonthClosePost = Static<typeof booksMonthClosePostSchema>;

/**
 * The close of one month. `not_ended` before the day after its last day
 * (`closesFrom`). An open month has its checks and the entries that the
 * close would post; a closed month has its proof.
 */
const booksMonthCloseViewSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(["not_ended", "open", "closing", "closed"] as const),
  closesFrom: ledgerDateSchema,
  checks: Type.Array(booksMonthCloseCheckSchema),
  posts: Type.Array(booksMonthClosePostSchema),
  /** The balance of 現金 (金庫) after the entries of the close, for the count. */
  safeBalance: Type.Integer(),
  closedAt: Type.Union([Type.String(), Type.Null()]),
  closedBy: Type.Union([ledgerActorSchema, Type.Null()]),
  proof: Type.Union([ledgerCloseProofSchema, Type.Null()]),
});
export type BooksMonthCloseView = Static<typeof booksMonthCloseViewSchema>;
export const parseBooksMonthCloseView = recordParser(
  booksMonthCloseViewSchema,
  "books.month_close",
);

/**
 * The close of a month: the cash that the admin counted in the safe, and
 * whether a difference posts to 現金過不足 in the same action.
 */
const booksMonthCloseRequestSchema = StrictObject({
  safeCount: Type.Integer({ minimum: 0, maximum: 100_000_000_000 }),
  postSafeDifference: Type.Boolean(),
});
export type BooksMonthCloseRequest = Static<
  typeof booksMonthCloseRequestSchema
>;
export const parseBooksMonthCloseRequest = recordParser(
  booksMonthCloseRequestSchema,
  "books.month_close_request",
);

/**
 * What a close did: `closed` with the closed month, or `refused` with the
 * checks that failed. `postingStarted` is true when this attempt reached the
 * step that posts the entries of the close. A refused close with
 * `postingStarted` false changed nothing in the books. With true, the books
 * moved between the checks and the finish: the entries that the attempt
 * posted stay in the books, and the month is open.
 */
const booksMonthCloseResultSchema = StrictObject({
  outcome: literalUnion(["closed", "refused"] as const),
  postingStarted: Type.Boolean(),
  close: booksMonthCloseViewSchema,
});
export type BooksMonthCloseResult = Static<typeof booksMonthCloseResultSchema>;
export const parseBooksMonthCloseResult = recordParser(
  booksMonthCloseResultSchema,
  "books.month_close_result",
);
