// The files that an admin uploads for the books (Plan 110 phase 7): a bank
// or card statement and a payroll file, as CSV. A Japanese bank writes its
// file in Shift_JIS or in UTF-8, with or without a byte order mark; the
// Workers runtime decodes both (`TextDecoder` takes `shift_jis`, also under
// its labels `sjis` and `windows-31j`, and checked with `fatal`). A file
// may have lines before its header, such as the account's name; the header
// is the first row with the named columns, and a row with no date (a total)
// is no line.
import {
  BOOKS_STATEMENT_HEADERS,
  type BooksStatementColumns,
} from "@kiji-kinetics/area-books-contract/ui/statements";
import {
  csvAmount,
  csvDate,
} from "@kiji-kinetics/area-books-contract/ui/csv-cells";
import { csvRows } from "@kiji-kinetics/std/csv";

/** A statement or payroll file is at most this many bytes. */
export const BOOKS_CSV_BYTE_LIMIT = 2 * 1024 * 1024;

/** The rows before the header that a file may have. */
const HEADER_SEARCH_ROWS = 15;

/** The text of a file: UTF-8 when it is valid UTF-8, else Shift_JIS; else null. */
export function decodeCsvFile(bytes: Uint8Array): string | null {
  for (const encoding of ["utf-8", "shift_jis"])
    try {
      const text = new TextDecoder(encoding, {
        fatal: true,
        ignoreBOM: false,
      }).decode(bytes);
      return text.startsWith("﻿") ? text.slice(1) : text;
    } catch {
      continue;
    }
  return null;
}

/** One line of a statement, in the order of time; the balance may come later. */
type StatementFileLine = Readonly<{
  date: string;
  text: string;
  /** Above 0 when the balance grows: money in for a bank, a charge for a card. */
  amount: number;
  balance: number | null;
}>;

type StatementFileRead =
  | Readonly<{ kind: "lines"; lines: readonly StatementFileLine[] }>
  | Readonly<{
      kind: "columns_needed";
      headers: readonly string[];
      sample: readonly (readonly string[])[];
    }>
  | Readonly<{ kind: "fault"; code: string }>;

const normal = (cell: string) => cell.trim().toLowerCase();

/** The columns of a header by the names that Pantry knows, or null. */
function knownColumns(header: readonly string[]): BooksStatementColumns | null {
  const find = (names: readonly string[]) =>
    header.find((cell) => names.includes(normal(cell)))?.trim() ?? null;
  const columns: BooksStatementColumns = {
    date: find(BOOKS_STATEMENT_HEADERS.date) ?? "",
    text: find(BOOKS_STATEMENT_HEADERS.text) ?? "",
    moneyOut: find(BOOKS_STATEMENT_HEADERS.moneyOut),
    moneyIn: find(BOOKS_STATEMENT_HEADERS.moneyIn),
    amount: find(BOOKS_STATEMENT_HEADERS.amount),
    balance: find(BOOKS_STATEMENT_HEADERS.balance),
  };
  const money =
    (columns.moneyOut !== null && columns.moneyIn !== null) ||
    columns.amount !== null;
  return columns.date !== "" && columns.text !== "" && money ? columns : null;
}

/** The place of the header row: the first row that holds each named column. */
function headerAt(
  table: readonly (readonly string[])[],
  names: readonly string[],
): number {
  return table
    .slice(0, HEADER_SEARCH_ROWS)
    .findIndex((row) =>
      names.every((name) => row.some((cell) => cell.trim() === name)),
    );
}

/**
 * The lines of a statement file by its column map: the map of the account,
 * else the names that Pantry knows; with neither, the header and a few
 * rows for the person to map. A bank's file needs its balance column; a
 * card's balance is the sum of its cycle, so its file needs none. The lines
 * come oldest first, also from a file that lists the newest first.
 */
export function readStatementFile(
  text: string,
  kind: "bank" | "card",
  columns: BooksStatementColumns | null,
): StatementFileRead {
  const table = csvRows(text);
  if (table === null || table.length === 0)
    return { kind: "fault", code: "statement_file_empty" };
  let map = columns;
  let at = -1;
  if (map !== null) at = headerAt(table, mappedNames(map));
  if (at < 0) {
    map = null;
    for (const [index, row] of table.slice(0, HEADER_SEARCH_ROWS).entries()) {
      const known = knownColumns(row);
      if (known === null) continue;
      map = known;
      at = index;
      break;
    }
  }
  if (map === null || at < 0) {
    const header =
      table
        .slice(0, HEADER_SEARCH_ROWS)
        .find((row) => row.filter((cell) => cell.trim() !== "").length >= 3) ??
      table[0]!;
    const start = table.indexOf(header) + 1;
    return {
      kind: "columns_needed",
      headers: header.map((cell) => cell.trim()).slice(0, 40),
      sample: table
        .slice(start, start + 4)
        .map((row) => row.map((cell) => cell.trim()).slice(0, 40)),
    };
  }
  if (kind === "bank" && map.balance === null)
    return { kind: "fault", code: "statement_no_balance" };
  const header = table[at]!.map((cell) => cell.trim());
  const index = (name: string | null) =>
    name === null ? -1 : header.indexOf(name);
  const place = {
    date: index(map.date),
    text: index(map.text),
    out: index(map.moneyOut),
    in: index(map.moneyIn),
    amount: index(map.amount),
    balance: index(map.balance),
  };
  const lines: StatementFileLine[] = [];
  for (const row of table.slice(at + 1)) {
    const date = csvDate(row[place.date] ?? "");
    if (date === null) continue;
    const cell = (at: number) => (at < 0 ? 0 : csvAmount(row[at] ?? ""));
    const out = cell(place.out);
    const into = cell(place.in);
    const signed = cell(place.amount);
    const balance =
      place.balance < 0 ? null : csvAmount(row[place.balance] ?? "");
    if (
      out === null ||
      into === null ||
      signed === null ||
      (place.balance >= 0 && balance === null)
    )
      return { kind: "fault", code: "statement_amount_invalid" };
    // A bank's amount grows its balance with money in; a card's with a charge.
    const amount =
      place.amount >= 0 ? signed : kind === "bank" ? into - out : out - into;
    if (amount === 0) continue;
    lines.push({
      date,
      text: (row[place.text] ?? "").trim().slice(0, 200),
      amount,
      balance: kind === "card" ? null : balance,
    });
  }
  if (lines.length === 0)
    return { kind: "fault", code: "statement_file_empty" };
  return {
    kind: "lines",
    lines: newestFirst(lines) ? lines.toReversed() : lines,
  };
}

/**
 * Whether a file lists the newest line first: its first date is after its
 * last; with one date only, its balances run the other way (each line's
 * balance is the one below it and its own amount).
 */
function newestFirst(lines: readonly StatementFileLine[]): boolean {
  const first = lines[0]!;
  const last = lines.at(-1)!;
  if (first.date !== last.date) return first.date > last.date;
  const runs = (ordered: readonly StatementFileLine[]) =>
    ordered.every((line, index) => {
      const before = ordered[index - 1];
      return (
        before === undefined ||
        line.balance === null ||
        before.balance === null ||
        before.balance + line.amount === line.balance
      );
    });
  return lines.length > 1 && !runs(lines) && runs(lines.toReversed());
}

/** The names of a column map, for the search of its header row. */
function mappedNames(columns: BooksStatementColumns): string[] {
  return [
    columns.date,
    columns.text,
    columns.moneyOut,
    columns.moneyIn,
    columns.amount,
    columns.balance,
  ].filter((name): name is string => name !== null);
}

/** One pay run of a payroll file: its totals, as the payroll program gives them. */
type PayrollRun = Readonly<{
  runId: string;
  payDate: string;
  gross: number;
  withheldTax: number;
  socialInsurance: number;
  residentTax: number;
  net: number;
}>;

/** The names of the columns of a payroll file. */
const PAYROLL_HEADERS = {
  payDate: ["支給日", "支払日", "給与支給日", "pay date", "date"],
  run: ["支給回", "回", "給与", "支給区分", "run"],
  gross: ["総支給額", "支給合計", "支給額合計", "総支給", "gross"],
  withheldTax: ["源泉所得税", "所得税", "withheld tax", "withholding tax"],
  socialInsurance: [
    "社会保険料",
    "社会保険料合計",
    "社会保険料計",
    "social insurance",
  ],
  residentTax: ["住民税", "resident tax"],
  net: ["差引支給額", "差引支給合計", "振込額", "手取額", "net pay", "net"],
} as const;

/** The parts of social insurance, summed when the file has no total. */
const SOCIAL_PARTS = [
  "健康保険料",
  "介護保険料",
  "厚生年金保険料",
  "厚生年金",
  "雇用保険料",
];

/**
 * The pay runs of a payroll file (the totals of each run), or the fault:
 * each run needs its date, its gross wages and its net pay, and its gross
 * equals the withheld tax, the social insurance, the resident tax and the
 * net pay together. Pantry calculates no pay.
 */
export function readPayrollFile(
  text: string,
): Readonly<{ ok: true; runs: PayrollRun[] } | { ok: false; code: string }> {
  const table = csvRows(text);
  if (table === null || table.length === 0)
    return { ok: false, code: "payroll_file_empty" };
  const at = table
    .slice(0, HEADER_SEARCH_ROWS)
    .findIndex(
      (row) =>
        row.some((cell) =>
          PAYROLL_HEADERS.payDate.includes(normal(cell) as never),
        ) &&
        row.some((cell) =>
          PAYROLL_HEADERS.gross.includes(normal(cell) as never),
        ),
    );
  if (at < 0) return { ok: false, code: "payroll_columns_unknown" };
  const header = table[at]!.map(normal);
  const column = (names: readonly string[]) =>
    header.findIndex((cell) => names.includes(cell));
  const place = {
    payDate: column(PAYROLL_HEADERS.payDate),
    run: column(PAYROLL_HEADERS.run),
    gross: column(PAYROLL_HEADERS.gross),
    withheldTax: column(PAYROLL_HEADERS.withheldTax),
    socialInsurance: column(PAYROLL_HEADERS.socialInsurance),
    residentTax: column(PAYROLL_HEADERS.residentTax),
    net: column(PAYROLL_HEADERS.net),
  };
  const parts = SOCIAL_PARTS.map((name) => header.indexOf(name)).filter(
    (index) => index >= 0,
  );
  if (place.net < 0) return { ok: false, code: "payroll_columns_unknown" };
  const runs: PayrollRun[] = [];
  const seen = new Map<string, number>();
  for (const row of table.slice(at + 1)) {
    const payDate = csvDate(row[place.payDate] ?? "");
    if (payDate === null) continue;
    const amount = (index: number) =>
      index < 0 ? 0 : csvAmount(row[index] ?? "");
    const values = {
      gross: amount(place.gross),
      withheldTax: amount(place.withheldTax),
      socialInsurance:
        place.socialInsurance >= 0
          ? amount(place.socialInsurance)
          : parts.reduce<number | null>((sum, index) => {
              const part = amount(index);
              return sum === null || part === null ? null : sum + part;
            }, 0),
      residentTax: amount(place.residentTax),
      net: amount(place.net),
    };
    if (Object.values(values).some((value) => value === null || value < 0))
      return { ok: false, code: "payroll_amount_invalid" };
    const run = values as { [Key in keyof typeof values]: number };
    if (
      run.gross !==
      run.withheldTax + run.socialInsurance + run.residentTax + run.net
    )
      return { ok: false, code: "payroll_unbalanced" };
    // The run of the date: its name in the file, else its place on that day.
    const name = place.run < 0 ? "" : (row[place.run] ?? "").trim();
    const base = `${payDate}${name === "" ? "" : `.${name}`}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    runs.push({
      runId: count === 1 ? base : `${base}.${count}`,
      payDate,
      ...run,
    });
  }
  return runs.length === 0
    ? { ok: false, code: "payroll_file_empty" }
    : { ok: true, runs };
}
