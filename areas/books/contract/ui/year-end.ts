// The year end of the Books page (Plan 113): the Year sheet of one business
// year with its statements and its checks, and the close that a person
// sends. A check reads the books and the rule table and gives items; an
// item names the entries and the rule. A check that finds nothing gives no
// item. No check exists only to raise a shop's tax: an item that the law
// lets a person decide can be accepted, and the close keeps the answer.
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

/**
 * The checks of the year end. `months_open`, `drafts_waiting` and
 * `write_off_unposted` are steps that the close needs; each other check is
 * a rule of the books or of the tax law.
 */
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

/**
 * One item of a check. `key` names it inside its check: an account, an
 * entry, an asset or a month. `blocking` is a step that the close needs, or
 * books that are wrong; each other item is for the person to decide, and
 * the person can accept it. `ruleKey` is the row of the rule table, with
 * its source.
 */
const booksYearCheckItemSchema = StrictObject({
  check: literalUnion(BOOKS_YEAR_CHECKS),
  key: textLimit(Type.String({ minLength: 1, maxLength: 120 })),
  blocking: Type.Boolean(),
  accountCode: Type.Union([ledgerCodeSchema, Type.Null()]),
  /** The amount of the item, and the limit or the other side that it compares with. */
  amount: Type.Union([Type.Integer(), Type.Null()]),
  limit: Type.Union([Type.Integer(), Type.Null()]),
  /** The effect on the income of the year when the item stays, or null. */
  incomeEffect: Type.Union([Type.Integer(), Type.Null()]),
  entryIds: Type.Array(Type.String(), { maxItems: 20 }),
  ruleKey: Type.Union([Type.String(), Type.Null()]),
});
export type BooksYearCheckItem = Static<typeof booksYearCheckItemSchema>;

/** The key of an item in the close: its check and its key. */
export function booksYearCheckKey(
  item: Pick<BooksYearCheckItem, "check" | "key">,
): string {
  return `${item.check}:${item.key}`;
}

/**
 * The Year sheet: the business year with what keeps it open, its
 * statements from the books as they are now, and the items of its checks.
 */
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
  /** Each business year of the books, the newest first. */
  years: Type.Array(ledgerYearReadSchema),
});
export type BooksYearList = Static<typeof booksYearListSchema>;
export const parseBooksYearList = recordParser(
  booksYearListSchema,
  "books.years",
);

/**
 * The close of a business year: the two figures of the statements that the
 * person saw, and the items that the person accepts.
 */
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
