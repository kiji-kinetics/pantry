// The business years of the books (Plan 113 phase 2; migration step 10). A
// business year is twelve months from the start month of the books; the
// first year of the business is shorter when the business began inside it
// (a new company), and the books then start with the business. A year
// closes after its months, and the statements of a year are sums of the
// accounts in the layout of the pack.
import { Type, type Static } from "typebox";

import {
  NonNegativeInteger,
  StrictObject,
  literalUnion,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

import { ledgerPreviousMonth } from "./local-date.ts";
import {
  ledgerActorSchema,
  ledgerCodeSchema,
  ledgerMonthSchema,
  ledgerYearProofSchema,
  ledgerYearSchema,
  type LedgerAccountKind,
  type LedgerBooks,
  type LedgerSide,
} from "./records.ts";

export type LedgerYear = Static<typeof ledgerYearSchema>;

/** The months of one business year of the books. */
export type LedgerBusinessYear = Readonly<{
  /** The first month of the year on the calendar of the business year. */
  year: string;
  /** The first month of the year in the books. */
  firstMonth: string;
  lastMonth: string;
  /**
   * The months of the business in the year: from the start of the year, or
   * from the month that the business began (`businessStartMonth`, else the
   * first month of the books) when it is later, to `lastMonth`.
   */
  months: number;
}>;

type YearCalendar = Pick<
  LedgerBooks,
  "businessYearStartMonth" | "firstMonth" | "businessStartMonth"
>;

function monthIndex(month: string): number {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  return year * 12 + monthNumber - 1;
}

/** The count of the months from `first` to `last`, both included. */
export function ledgerMonthCount(first: string, last: string): number {
  return monthIndex(last) - monthIndex(first) + 1;
}

/**
 * The first month of the business in a business year: its start, or the
 * month that the business began in it. A return of the year starts here;
 * the books of the year start at `firstMonth`.
 */
export function ledgerBusinessStart(year: LedgerBusinessYear): string {
  const index = monthIndex(year.lastMonth) - year.months + 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The business year that holds `month`. */
export function ledgerBusinessYear(
  books: YearCalendar,
  month: string,
): LedgerBusinessYear {
  const [calendarYear, monthNumber] = month.split("-").map(Number) as [
    number,
    number,
  ];
  const start = String(books.businessYearStartMonth).padStart(2, "0");
  const startYear =
    monthNumber >= books.businessYearStartMonth
      ? calendarYear
      : calendarYear - 1;
  const year = `${startYear}-${start}`;
  const lastMonth = ledgerPreviousMonth(`${startYear + 1}-${start}`);
  const firstMonth = year < books.firstMonth ? books.firstMonth : year;
  const began = books.businessStartMonth ?? books.firstMonth;
  return {
    year,
    firstMonth,
    lastMonth,
    months: ledgerMonthCount(year < began ? began : year, lastMonth),
  };
}

/**
 * Each business year of the books from their first year to the year that
 * holds `month`, the oldest first.
 */
export function ledgerBusinessYears(
  books: YearCalendar,
  month: string,
): LedgerBusinessYear[] {
  const years: LedgerBusinessYear[] = [];
  for (
    let each = ledgerBusinessYear(books, books.firstMonth), guard = 0;
    each.year <= month && guard < 200;
    guard += 1
  ) {
    years.push(each);
    const next = `${Number(each.year.slice(0, 4)) + 1}${each.year.slice(4)}`;
    each = ledgerBusinessYear(books, next);
  }
  return years;
}

/**
 * One business year with what still keeps it open: the months that are not
 * closed, and the count of the drafts that wait in it.
 */
export const ledgerYearReadSchema = StrictObject({
  ...ledgerYearSchema.properties,
  /** Whether the last month of the year has ended on the clock of the books. */
  ended: Type.Boolean(),
  openMonths: Type.Array(ledgerMonthSchema),
  waitingDrafts: NonNegativeInteger,
});
export type LedgerYearRead = Static<typeof ledgerYearReadSchema>;
export const parseLedgerYearRead = recordParser(
  ledgerYearReadSchema,
  "ledger.year",
);

const ledgerYearListSchema = StrictObject({
  /** Each business year of the books, the newest first. */
  years: Type.Array(ledgerYearReadSchema),
});
export type LedgerYearList = Static<typeof ledgerYearListSchema>;
export const parseLedgerYearList = recordParser(
  ledgerYearListSchema,
  "ledger.years",
);

/** The close of a business year, with the proof that the person saw. */
const closeLedgerYearSchema = StrictObject({
  actor: ledgerActorSchema,
  proof: ledgerYearProofSchema,
});
export type CloseLedgerYear = Static<typeof closeLedgerYearSchema>;
export const parseCloseLedgerYear = recordParser(
  closeLedgerYearSchema,
  "ledger.close_year",
);

const LEDGER_STATEMENT_LINE_KINDS = ["heading", "line", "total"] as const;

/**
 * One line of a statement. A `line` is the sum of its accounts, signed on
 * the side of the line; a `total` is a sum of lines; a `heading` has no
 * amount. `accounts` names each account of a line that is not zero.
 */
const ledgerStatementLineSchema = StrictObject({
  code: ledgerCodeSchema,
  nameJa: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
  nameEn: textLimit(Type.String({ minLength: 1, maxLength: 80 })),
  kind: literalUnion(LEDGER_STATEMENT_LINE_KINDS),
  depth: Type.Integer({ minimum: 0, maximum: 4 }),
  amount: Type.Union([Type.Integer(), Type.Null()]),
  accounts: Type.Array(
    StrictObject({ accountCode: ledgerCodeSchema, amount: Type.Integer() }),
  ),
});
export type LedgerStatementLine = Static<typeof ledgerStatementLineSchema>;

/**
 * The statements of one business year: the balance sheet at its end, the
 * profit and loss of its months, and the changes of each equity account.
 * No entry closes the year: the profit of the year is added to the retained
 * earnings line of the balance sheet. An open year answers the books as
 * they are now.
 */
export const ledgerStatementsSchema = StrictObject({
  year: ledgerYearSchema,
  balanceSheet: Type.Array(ledgerStatementLineSchema),
  incomeStatement: Type.Array(ledgerStatementLineSchema),
  /**
   * Each equity account: the balance at the start of the year, the change
   * by the entries of the year, the profit of the year (the retained
   * earnings account only) and the balance at the end.
   */
  equity: Type.Array(
    StrictObject({
      accountCode: ledgerCodeSchema,
      opening: Type.Integer(),
      change: Type.Integer(),
      netIncome: Type.Integer(),
      closing: Type.Integer(),
    }),
  ),
  netIncome: Type.Integer(),
  totalAssets: Type.Integer(),
});
export type LedgerStatements = Static<typeof ledgerStatementsSchema>;
export const parseLedgerStatements = recordParser(
  ledgerStatementsSchema,
  "ledger.statements",
);

type LayoutLineHead = Readonly<{
  code: string;
  nameJa: string;
  nameEn: string;
  depth: number;
}>;

/**
 * One line of the statement layout of a pack. An `accounts` line sums its
 * accounts on its side; `rest` adds each account of that kind that no line
 * of the layout names, so an account that a person added still counts.
 * `netIncome` adds the profit of the year (the retained earnings line). A
 * `total` adds the lines of `plus` and takes away the lines of `minus`.
 */
export type LedgerStatementLayoutLine =
  | (LayoutLineHead & Readonly<{ kind: "heading" }>)
  | (LayoutLineHead &
      Readonly<{
        kind: "accounts";
        side: LedgerSide;
        accounts: readonly string[];
        rest?: LedgerAccountKind;
        netIncome?: true;
      }>)
  | (LayoutLineHead &
      Readonly<{
        kind: "total";
        plus: readonly string[];
        minus?: readonly string[];
      }>);

/** The statements of a pack for one form of books. */
export type LedgerStatementLayout = Readonly<{
  balanceSheet: readonly LedgerStatementLayoutLine[];
  incomeStatement: readonly LedgerStatementLayoutLine[];
  /** The line of the income statement that is the profit of the year. */
  netIncomeLine: string;
  /** The line of the balance sheet that is the total of the assets. */
  totalAssetsLine: string;
}>;
