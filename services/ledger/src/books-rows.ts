// The row reads and the small helpers of the books store (books.ts): an
// entry and its lines, the cursor of the entry pages, the change kinds,
// a month and its state, and the revision of the books.
// The domain of one set of books (Plan 110). One function posts an entry. It
// refuses an entry whose debits and credits differ, an entry in a closed
// period and a second first entry for one source. A correction is a reversal
// and a new entry that names the entry that it replaces.
import {
  type AddLedgerAccount,
  type LedgerBooks,
  type LedgerLine,
  type LedgerLineInput,
  type LedgerCloseProof,
  type LedgerPeriodDetail,
  ledgerNextMonth,
  type LedgerStatementLayout,
} from "@kiji-kinetics/ledger-contracts";

import {
  type SqlRow,
  sqlActor,
  sqlRows,
  sqlText,
  sqlNumber,
  sqlOptionalText,
} from "./sql.ts";

/** The registration number of a post input, when there is one. */
export function registration(
  value: string | null | undefined,
): Readonly<{ registrationNumber?: string }> {
  return value == null ? {} : { registrationNumber: value };
}

/** The stored facts of an entry row with its lines: the read and the export share them. */
export function entryFacts(sql: SqlStorage, row: SqlRow) {
  const entryId = sqlText(row, "entry_id");
  return {
    entryId,
    bookDate: sqlText(row, "book_date"),
    period: sqlText(row, "period"),
    source: {
      kind: sqlText(row, "source_kind"),
      id: sqlText(row, "source_id"),
    },
    memo: sqlText(row, "memo"),
    counterparty: sqlText(row, "counterparty"),
    registrationNumber: sqlOptionalText(row, "registration_number"),
    actor: sqlActor(row, "actor")!,
    confirmer: sqlActor(row, "confirmer"),
    reversesEntryId: sqlOptionalText(row, "reverses_entry_id"),
    replacesEntryId: sqlOptionalText(row, "replaces_entry_id"),
    postedAt: sqlText(row, "posted_at"),
    lines: entryLines(sql, entryId),
  };
}

/** The lines of one entry, in their order. */
function entryLines(sql: SqlStorage, entryId: string): LedgerLine[] {
  return sqlRows(
    sql,
    "SELECT * FROM ledger_line WHERE entry_id = ? ORDER BY line_no",
    entryId,
  ).map((line) => ({
    lineNo: sqlNumber(line, "line_no"),
    accountCode: sqlText(line, "account_code"),
    subAccountCode: sqlOptionalText(line, "sub_account_code"),
    side: sqlText(line, "side") === "credit" ? "credit" : "debit",
    amount: sqlNumber(line, "amount"),
    taxCategory: sqlText(line, "tax_category"),
    taxAmount: sqlNumber(line, "tax_amount"),
    invoiceState: sqlOptionalText(line, "invoice_state"),
    memo: sqlText(line, "memo"),
  }));
}

/** The entries of one page of the entry list. */
export const ENTRY_PAGE_SIZE = 500;

/** The book date and the sequence of the last entry of a page. */
export function parseEntryCursor(
  cursor: string | undefined,
): Readonly<{ bookDate: string; seq: number }> | undefined {
  const match =
    cursor === undefined
      ? null
      : /^([0-9]{4}-[0-9]{2}-[0-9]{2})\.([0-9]{1,15})$/u.exec(cursor);
  return match === null
    ? undefined
    : { bookDate: match[1]!, seq: Number(match[2]) };
}

export const ENTRY_SELECT = `SELECT e.*, (SELECT r.entry_id FROM ledger_entry r WHERE r.reverses_entry_id = e.entry_id) AS reversed_by_entry_id, (SELECT n.entry_id FROM ledger_entry n WHERE n.replaces_entry_id = e.entry_id) AS replaced_by_entry_id FROM ledger_entry e`;

export function reversedLine(line: LedgerLine): LedgerLineInput {
  return {
    accountCode: line.accountCode,
    ...(line.subAccountCode === null
      ? {}
      : { subAccountCode: line.subAccountCode }),
    side: line.side === "debit" ? "credit" : "debit",
    amount: line.amount,
    taxCategory: line.taxCategory,
    taxAmount: line.taxAmount,
    ...(line.invoiceState === null ? {} : { invoiceState: line.invoiceState }),
    memo: line.memo,
  };
}

export function normalSideOf(
  kind: AddLedgerAccount["kind"],
): "debit" | "credit" {
  return kind === "asset" || kind === "expense" ? "debit" : "credit";
}

/**
 * The statements of a pack with no layout: one line for each kind of
 * account, and the profit of the year in the equity line.
 */
export const KIND_STATEMENTS: LedgerStatementLayout = {
  balanceSheet: [
    {
      kind: "accounts",
      code: "assets",
      nameJa: "資産",
      nameEn: "Assets",
      depth: 0,
      side: "debit",
      accounts: [],
      rest: "asset",
    },
    {
      kind: "accounts",
      code: "liabilities",
      nameJa: "負債",
      nameEn: "Liabilities",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "liability",
    },
    {
      kind: "accounts",
      code: "equity",
      nameJa: "純資産",
      nameEn: "Equity",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "equity",
      netIncome: true,
    },
    {
      kind: "total",
      code: "liabilities_and_equity",
      nameJa: "負債純資産合計",
      nameEn: "Liabilities and equity",
      depth: 0,
      plus: ["liabilities", "equity"],
    },
  ],
  incomeStatement: [
    {
      kind: "accounts",
      code: "revenue",
      nameJa: "収益",
      nameEn: "Revenue",
      depth: 0,
      side: "credit",
      accounts: [],
      rest: "revenue",
    },
    {
      kind: "accounts",
      code: "expenses",
      nameJa: "費用",
      nameEn: "Expenses",
      depth: 0,
      side: "debit",
      accounts: [],
      rest: "expense",
    },
    {
      kind: "total",
      code: "net_income",
      nameJa: "当期純利益",
      nameEn: "Net income",
      depth: 0,
      plus: ["revenue"],
      minus: ["expenses"],
    },
  ],
  netIncomeLine: "net_income",
  totalAssetsLine: "assets",
};

/** The source kind of the entries that the engine's own close posts. */
export const PERIOD_CLOSE_SOURCE = "period_close";

/** The month that the business began, only when the books have one. */
export function optionalMonth(
  value: string | null,
): Pick<LedgerBooks, "businessStartMonth"> {
  return value === null ? {} : { businessStartMonth: value };
}

/** A row of `ledger_period` with its close and its proof. */
export function periodDetail(row: SqlRow): LedgerPeriodDetail {
  const kinds = sqlOptionalText(row, "close_source_kinds");
  const proof = sqlOptionalText(row, "proof");
  return {
    month: sqlText(row, "month"),
    state: periodState(sqlText(row, "state")),
    closedAt: sqlOptionalText(row, "closed_at"),
    closedBy: sqlActor(row, "closed_by"),
    closeSourceKinds: kinds === null ? [] : (JSON.parse(kinds) as string[]),
    proof: proof === null ? null : (JSON.parse(proof) as LedgerCloseProof),
  };
}

export function periodState(value: string): "open" | "closing" | "closed" {
  return value === "closed"
    ? "closed"
    : value === "closing"
      ? "closing"
      : "open";
}

export function validDate(value: string): boolean {
  const instant = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === value
  );
}

/** Each month from `first` to `last`, both included. */
export function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  for (
    let month = first, guard = 0;
    month <= last && guard < 1200;
    month = ledgerNextMonth(month), guard += 1
  )
    months.push(month);
  return months;
}

/**
 * Counts one change of live books in their revision, inside the change's
 * transaction. An export reads it to learn that the books changed.
 */
export function countChange(sql: SqlStorage): void {
  sql.exec("UPDATE ledger_life SET revision = revision + 1");
}

/** The count of the changes of the books. */
export function booksRevision(sql: SqlStorage): number {
  return sqlNumber(
    sqlRows(sql, "SELECT revision FROM ledger_life")[0]!,
    "revision",
  );
}
