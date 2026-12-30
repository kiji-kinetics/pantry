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

const BOOKS_MONTH_CLOSE_CHECK_STATES = ["ok", "fail", "todo"] as const;

const amountSchema = Type.Union([Type.Integer(), Type.Null()]);

const booksMonthCloseCheckSchema = StrictObject({
  code: literalUnion(BOOKS_MONTH_CLOSE_CHECKS),
  state: literalUnion(BOOKS_MONTH_CLOSE_CHECK_STATES),
  dates: Type.Array(ledgerDateSchema, { maxItems: 62 }),
  month: Type.Union([ledgerMonthSchema, Type.Null()]),
  count: Type.Union([NonNegativeInteger, Type.Null()]),
  books: amountSchema,
  expected: amountSchema,
  account: Type.Union([
    StrictObject({
      subAccountCode: ledgerCodeSchema,
      nameJa: Type.String(),
      nameEn: Type.String(),
    }),
    Type.Null(),
  ]),
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
});
export type BooksMonthCloseCheck = Static<typeof booksMonthCloseCheckSchema>;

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

const booksMonthClosePostSchema = StrictObject({
  kind: literalUnion(BOOKS_MONTH_CLOSE_POSTS),
  bookDate: ledgerDateSchema,
  memo: textLimit(Type.String({ maxLength: 200 })),
  amount: Type.Union([NonNegativeInteger, Type.Null()]),
});
export type BooksMonthClosePost = Static<typeof booksMonthClosePostSchema>;

const booksMonthCloseViewSchema = StrictObject({
  month: ledgerMonthSchema,
  state: literalUnion(["not_ended", "open", "closing", "closed"] as const),
  closesFrom: ledgerDateSchema,
  checks: Type.Array(booksMonthCloseCheckSchema),
  posts: Type.Array(booksMonthClosePostSchema),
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

const booksMonthCloseRequestSchema = StrictObject({
  safeCount: Type.Integer({ minimum: 0, maximum: 100_000_000_000 }),
  postSafeDifference: Type.Boolean(),
});
export type BooksMonthCloseRequest = Static<
  typeof booksMonthCloseRequestSchema
>;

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
