// The fixed entries of the Books page (Plan 110 phase 6): what the page and
// the agent's card send, and what the post of a month answers. A fixed entry
// is a contract that the books post each month: rent, insurance, a
// subscription, or a loan with the repayment schedule of its bank
// (返済予定表). The engine keeps each one (migration step 7); Books chooses
// its accounts from its kind.
import { Type, type Static } from "typebox";

import {
  PositiveInteger,
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import {
  ledgerMonthSchema,
  ledgerScheduleFault,
  type LedgerScheduleRow,
} from "@kiji-kinetics/ledger-contracts";
import { csvRows } from "@kiji-kinetics/std/csv";

export const BOOKS_FIXED_ENTRY_KINDS = [
  "rent",
  "insurance",
  "subscription",
  "loan",
] as const;
export type BooksFixedEntryKind = (typeof BOOKS_FIXED_ENTRY_KINDS)[number];

/** The account that each kind posts to, in the `jp` chart. */
export const BOOKS_FIXED_ENTRY_ACCOUNT: Readonly<
  Record<BooksFixedEntryKind, string>
> = {
  rent: "rent",
  insurance: "insurance",
  subscription: "communication",
  loan: "loans_payable",
};

/** The account that pays each fixed entry: the bank (普通預金). */
export const BOOKS_FIXED_ENTRY_PAYER = "ordinary_deposits";
/** The account of a loan's interest (支払利息). */
export const BOOKS_FIXED_ENTRY_INTEREST = "interest_expense";

/** A schedule CSV has at most this many characters: 480 rows and more. */
const SCHEDULE_CSV_LIMIT = 60_000;

/**
 * A new fixed entry. Rent, insurance and a subscription have an amount with
 * tax and a day of the month; a loan has the CSV of its schedule (date,
 * principal, interest, balance), and its days are the dates of the rows.
 */
const booksFixedEntryRequestSchema = StrictObject({
  kind: Type.Unsafe<BooksFixedEntryKind>(
    Type.Union(BOOKS_FIXED_ENTRY_KINDS.map((kind) => Type.Literal(kind))),
  ),
  memo: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
  counterparty: Type.Optional(textLimit(Type.String({ maxLength: 120 }))),
  /** The T-number of a qualified invoice issuer, `T` and 13 digits. */
  registrationNumber: Type.Optional(Type.String({ pattern: "^T[0-9]{13}$" })),
  amount: Type.Optional(PositiveInteger),
  dayOfMonth: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 })),
  firstMonth: ledgerMonthSchema,
  /** The last month that posts; none for a contract with no end. */
  endMonth: Type.Optional(ledgerMonthSchema),
  scheduleCsv: Type.Optional(
    textLimit(Type.String({ minLength: 1, maxLength: SCHEDULE_CSV_LIMIT })),
  ),
});
export type BooksFixedEntryRequest = Static<
  typeof booksFixedEntryRequestSchema
>;
export const parseBooksFixedEntryRequest = recordParser(
  booksFixedEntryRequestSchema,
  "books.fixed_entry",
);

/** The end of a fixed entry: it posts nothing from `fromMonth` on. */
const booksFixedEntryEndRequestSchema = StrictObject({
  fromMonth: ledgerMonthSchema,
});
export const parseBooksFixedEntryEndRequest = recordParser(
  booksFixedEntryEndRequestSchema,
  "books.fixed_entry_end",
);

const countSchema = Type.Integer({ minimum: 0 });

/**
 * What the post of a month's fixed entries did: the entries that posted
 * now, and the ones that were in the books already. A second post of the
 * month posts nothing.
 */
const booksFixedEntriesPostResultSchema = StrictObject({
  month: ledgerMonthSchema,
  posted: countSchema,
  inBooks: countSchema,
});
export type BooksFixedEntriesPostResult = Static<
  typeof booksFixedEntriesPostResultSchema
>;
export const parseBooksFixedEntriesPostResult = recordParser(
  booksFixedEntriesPostResultSchema,
  "books.fixed_entries_post",
);

/** The names of the columns of a schedule, in English and in Japanese. */
const COLUMNS: Readonly<Record<keyof LedgerScheduleRow, readonly string[]>> = {
  date: ["date", "返済日", "日付", "返済期日"],
  principal: ["principal", "元金", "返済元金", "元金返済額"],
  interest: ["interest", "利息", "利息額", "支払利息"],
  balance: ["balance", "残高", "残元金", "返済後残高", "元金残高"],
};

const DATE = /^([0-9]{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})$/u;

/**
 * The rows of a loan's schedule from the CSV of the bank (返済予定表): a
 * date, the principal, the interest and the balance after the payment, in
 * that order or by the names of a header row. A cell may have commas and
 * `¥`. The principal of the rows must sum to the drop of the balance
 * (`ledgerScheduleFault`). The answer is the rows, or the fault in words.
 */
export function parseScheduleCsv(
  text: string,
): Readonly<
  { ok: true; rows: LedgerScheduleRow[] } | { ok: false; fault: string }
> {
  const table = csvRows(text);
  if (table === null || table.length === 0)
    return { ok: false, fault: "The file has no rows" };
  const header = table[0]!.map((cell) => cell.trim().toLowerCase());
  const named = (Object.keys(COLUMNS) as (keyof LedgerScheduleRow)[]).map(
    (column) => header.findIndex((cell) => COLUMNS[column].includes(cell)),
  );
  const hasHeader = named.every((index) => index >= 0);
  if (!hasHeader && DATE.exec(table[0]![0]?.trim() ?? "") === null)
    table.shift();
  const [dateAt, principalAt, interestAt, balanceAt] = hasHeader
    ? named
    : [0, 1, 2, 3];
  const rows: LedgerScheduleRow[] = [];
  for (const [index, cells] of table.slice(hasHeader ? 1 : 0).entries()) {
    const at = `Row ${index + 1}`;
    const date = dateOf(cells[dateAt!] ?? "");
    const principal = amountOf(cells[principalAt!] ?? "");
    const interest = amountOf(cells[interestAt!] ?? "");
    const balance = amountOf(cells[balanceAt!] ?? "");
    if (date === null) return { ok: false, fault: `${at} has no date` };
    if (principal === null || interest === null || balance === null)
      return { ok: false, fault: `${at} has an amount that is not a number` };
    rows.push({ date, principal, interest, balance });
  }
  if (rows.length === 0) return { ok: false, fault: "The file has no rows" };
  const fault = ledgerScheduleFault(rows);
  return fault === undefined ? { ok: true, rows } : { ok: false, fault };
}

function dateOf(cell: string): string | null {
  const match = DATE.exec(cell.trim());
  if (match === null) return null;
  const [, year, month, day] = match;
  const date = `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const instant = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === date
    ? date
    : null;
}

function amountOf(cell: string): number | null {
  const digits = cell.trim().replace(/[¥￥,\s円]/gu, "");
  return /^[0-9]{1,13}$/u.test(digits) ? Number(digits) : null;
}
