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

export type LedgerBusinessYear = Readonly<{
  year: string;
  firstMonth: string;
  lastMonth: string;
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

export function ledgerMonthCount(first: string, last: string): number {
  return monthIndex(last) - monthIndex(first) + 1;
}

export function ledgerBusinessStart(year: LedgerBusinessYear): string {
  const index = monthIndex(year.lastMonth) - year.months + 1;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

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

export const ledgerYearReadSchema = StrictObject({
  ...ledgerYearSchema.properties,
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
  years: Type.Array(ledgerYearReadSchema),
});
export type LedgerYearList = Static<typeof ledgerYearListSchema>;
export const parseLedgerYearList = recordParser(
  ledgerYearListSchema,
  "ledger.years",
);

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

export const ledgerStatementsSchema = StrictObject({
  year: ledgerYearSchema,
  balanceSheet: Type.Array(ledgerStatementLineSchema),
  incomeStatement: Type.Array(ledgerStatementLineSchema),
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

export type LedgerStatementLayout = Readonly<{
  balanceSheet: readonly LedgerStatementLayoutLine[];
  incomeStatement: readonly LedgerStatementLayoutLine[];
  netIncomeLine: string;
  totalAssetsLine: string;
}>;
