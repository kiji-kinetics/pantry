import { Type, type Static } from "typebox";

import {
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerCodeSchema,
  ledgerStatementsSchema,
  ledgerYearReadSchema,
} from "@kiji-kinetics/ledger-contracts";

export const BOOKS_YEAR_CHECKS = [
  "months_open",
  "drafts_waiting",
  "write_off_unposted",
  "zero_accounts",
  "asset_limits",
  "director_pay",
  "entertainment",
  "unproved_balances",
  "tax_categories",
  "loss_carry_forward",
] as const;
export type BooksYearCheck = (typeof BOOKS_YEAR_CHECKS)[number];

const booksYearCheckItemSchema = StrictObject({
  check: literalUnion(BOOKS_YEAR_CHECKS),
  key: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  blocking: Type.Boolean(),
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  amount: Type.Union([Type.Integer(), Type.Null()]),
  limit: Type.Union([Type.Integer(), Type.Null()]),
  incomeEffect: Type.Union([Type.Integer(), Type.Null()]),
  entryIds: Type.Array(Type.String(), { maxItems: 20 }),
  ruleKey: Type.Union([Type.String(), Type.Null()]),
});
export type BooksYearCheckItem = Static<typeof booksYearCheckItemSchema>;

export function booksYearCheckKey(
  item: Pick<BooksYearCheckItem, "check" | "key">,
): string {
  return `${item.check}:${item.key}`;
}

const booksYearViewSchema = StrictObject({
  year: ledgerYearReadSchema,
  statements: ledgerStatementsSchema,
  checks: Type.Array(booksYearCheckItemSchema),
});
export type BooksYearView = Static<typeof booksYearViewSchema>;
export const parseBooksYearView = recordParser(
  booksYearViewSchema,
  "books.year_view",
);

const booksYearListSchema = StrictObject({
  years: Type.Array(ledgerYearReadSchema),
});
export type BooksYearList = Static<typeof booksYearListSchema>;
export const parseBooksYearList = recordParser(
  booksYearListSchema,
  "books.years",
);

const booksYearCloseRequestSchema = StrictObject({
  netIncome: Type.Integer(),
  totalAssets: Type.Integer(),
  accepted: Type.Array(
    textLimit(Type.String({ minLength: 1, maxLength: 160 })),
    { maxItems: 200 },
  ),
});
export type BooksYearCloseRequest = Static<typeof booksYearCloseRequestSchema>;
export const parseBooksYearCloseRequest = recordParser(
  booksYearCloseRequestSchema,
  "books.year_close_request",
);
