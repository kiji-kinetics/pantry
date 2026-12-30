import {
  ledgerBusinessYear,
  ledgerNextMonth,
  type LedgerActor,
  type LedgerBooks,
  type LedgerBusinessYear,
  type LedgerYear,
  type LedgerYearProof,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";

import { type SqlRow, sqlActor, sqlNumber, sqlRows, sqlText } from "./sql.ts";

export const LEDGER_YEAR_TABLE = `
CREATE TABLE ledger_year (
  year TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('closed')),
  closed_at TEXT NOT NULL,
  closed_by_kind TEXT NOT NULL,
  closed_by_id TEXT NOT NULL,
  proof TEXT NOT NULL
);
`;

function yearRow(sql: SqlStorage, year: string): SqlRow | undefined {
  return sqlRows(sql, "SELECT * FROM ledger_year WHERE year = ?", year)[0];
}

export function yearOf(
  sql: SqlStorage,
  business: LedgerBusinessYear,
): LedgerYear {
  const row = yearRow(sql, business.year);
  return row === undefined
    ? {
        ...business,
        state: "open",
        closedAt: null,
        closedBy: null,
        proof: null,
      }
    : {
        ...business,
        state: "closed",
        closedAt: sqlText(row, "closed_at"),
        closedBy: sqlActor(row, "closed_by"),
        proof: JSON.parse(sqlText(row, "proof")) as LedgerYearProof,
      };
}

export function closedYears(
  sql: SqlStorage,
  books: Pick<LedgerBooks, "businessYearStartMonth" | "firstMonth">,
): LedgerYear[] {
  return sqlRows(sql, "SELECT year FROM ledger_year ORDER BY year").map((row) =>
    yearOf(sql, ledgerBusinessYear(books, sqlText(row, "year"))),
  );
}

function openMonthsOf(sql: SqlStorage, business: LedgerBusinessYear): string[] {
  const closed = new Set(
    sqlRows(
      sql,
      "SELECT month FROM ledger_period WHERE state = 'closed' AND month >= ? AND month <= ?",
      business.firstMonth,
      business.lastMonth,
    ).map((row) => sqlText(row, "month")),
  );
  const open: string[] = [];
  for (
    let month = business.firstMonth;
    month <= business.lastMonth;
    month = ledgerNextMonth(month)
  )
    if (!closed.has(month)) open.push(month);
  return open;
}

function waitingDraftsOf(
  sql: SqlStorage,
  business: LedgerBusinessYear,
): number {
  return sqlNumber(
    sqlRows(
      sql,
      "SELECT COUNT(*) AS count FROM ledger_draft WHERE state = 'waiting' AND period >= ? AND period <= ?",
      business.firstMonth,
      business.lastMonth,
    )[0]!,
    "count",
  );
}

export function readYear(
  sql: SqlStorage,
  business: LedgerBusinessYear,
  thisMonth: string,
): LedgerYearRead {
  return {
    ...yearOf(sql, business),
    ended: business.lastMonth < thisMonth,
    openMonths: openMonthsOf(sql, business),
    waitingDrafts: waitingDraftsOf(sql, business),
  };
}

export function insertYearClose(
  sql: SqlStorage,
  close: Readonly<{
    year: string;
    state: "closed";
    proof: LedgerYearProof;
    actor: LedgerActor;
    at: string;
  }>,
): void {
  sql.exec(
    "INSERT INTO ledger_year (year, state, closed_at, closed_by_kind, closed_by_id, proof) VALUES (?, ?, ?, ?, ?, ?)",
    close.year,
    close.state,
    close.at,
    close.actor.kind,
    close.actor.id,
    JSON.stringify(close.proof),
  );
}
