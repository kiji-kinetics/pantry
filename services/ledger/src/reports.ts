// The trial balance (残高試算表) and the account ledger (総勘定元帳) of one
// month. A balance is signed on the normal side of its account. An account of
// revenue or expense starts each business year at zero; the year-end close
// that moves its balance to the equity is later work.
import type {
  LedgerAccount,
  LedgerAccountLedger,
  LedgerBooks,
  LedgerTrialBalance,
} from "@kiji-kinetics/ledger-contracts";

import { sqlNumber, sqlOptionalText, sqlRows, sqlText } from "./sql.ts";

/** The first month of the business year that holds `month`. */
export function businessYearStart(books: LedgerBooks, month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const startYear =
    monthNumber >= books.businessYearStartMonth ? year : year - 1;
  return `${startYear}-${String(books.businessYearStartMonth).padStart(2, "0")}`;
}

/** The first month whose lines count in the balance before `month`. */
function balanceFrom(
  books: LedgerBooks,
  account: LedgerAccount,
  month: string,
): string {
  return account.kind === "revenue" || account.kind === "expense"
    ? businessYearStart(books, month)
    : "0000-00";
}

function signed(account: LedgerAccount, debit: number, credit: number): number {
  return account.normalSide === "debit" ? debit - credit : credit - debit;
}

export function trialBalance(
  sql: SqlStorage,
  books: LedgerBooks,
  accounts: readonly LedgerAccount[],
  month: string,
): LedgerTrialBalance {
  const totals = new Map<
    string,
    { before: [number, number]; month: [number, number] }
  >();
  const yearStart = businessYearStart(books, month);
  for (const row of sqlRows(
    sql,
    `SELECT account_code,
       SUM(CASE WHEN period < ? AND side = 'debit' THEN amount ELSE 0 END) AS debit_before,
       SUM(CASE WHEN period < ? AND side = 'credit' THEN amount ELSE 0 END) AS credit_before,
       SUM(CASE WHEN period >= ? AND period < ? AND side = 'debit' THEN amount ELSE 0 END) AS debit_year,
       SUM(CASE WHEN period >= ? AND period < ? AND side = 'credit' THEN amount ELSE 0 END) AS credit_year,
       SUM(CASE WHEN period = ? AND side = 'debit' THEN amount ELSE 0 END) AS debit_month,
       SUM(CASE WHEN period = ? AND side = 'credit' THEN amount ELSE 0 END) AS credit_month
     FROM ledger_line WHERE period <= ? GROUP BY account_code`,
    month,
    month,
    yearStart,
    month,
    yearStart,
    month,
    month,
    month,
    month,
  )) {
    const code = sqlText(row, "account_code");
    const account = accounts.find((each) => each.code === code);
    if (account === undefined) continue;
    const inYear = balanceFrom(books, account, month) !== "0000-00";
    totals.set(code, {
      before: inYear
        ? [sqlNumber(row, "debit_year"), sqlNumber(row, "credit_year")]
        : [sqlNumber(row, "debit_before"), sqlNumber(row, "credit_before")],
      month: [sqlNumber(row, "debit_month"), sqlNumber(row, "credit_month")],
    });
  }
  let debitTotal = 0;
  let creditTotal = 0;
  const rows = accounts.flatMap((account) => {
    const total = totals.get(account.code);
    if (total === undefined) return [];
    const opening = signed(account, ...total.before);
    const [debit, credit] = total.month;
    if (opening === 0 && debit === 0 && credit === 0) return [];
    debitTotal += debit;
    creditTotal += credit;
    return [
      {
        accountCode: account.code,
        opening,
        debit,
        credit,
        closing: opening + signed(account, debit, credit),
      },
    ];
  });
  return { month, rows, debitTotal, creditTotal };
}

export function accountLedger(
  sql: SqlStorage,
  books: LedgerBooks,
  account: LedgerAccount,
  month: string,
): LedgerAccountLedger {
  const before = sqlRows(
    sql,
    `SELECT SUM(CASE WHEN side = 'debit' THEN amount ELSE 0 END) AS debit,
       SUM(CASE WHEN side = 'credit' THEN amount ELSE 0 END) AS credit
     FROM ledger_line WHERE account_code = ? AND period >= ? AND period < ?`,
    account.code,
    balanceFrom(books, account, month),
    month,
  )[0]!;
  const opening = signed(
    account,
    sqlNumber(before, "debit"),
    sqlNumber(before, "credit"),
  );
  let balance = opening;
  const rows = sqlRows(
    sql,
    `SELECT l.entry_id, l.side, l.amount, l.sub_account_code, e.book_date, e.memo,
       (SELECT group_concat(DISTINCT o.account_code) FROM ledger_line o
          WHERE o.entry_id = l.entry_id AND o.account_code != l.account_code) AS counters
     FROM ledger_line l JOIN ledger_entry e ON e.entry_id = l.entry_id
     WHERE l.account_code = ? AND l.period = ?
     ORDER BY e.book_date, e.seq, l.line_no`,
    account.code,
    month,
  ).map((row) => {
    const side =
      sqlText(row, "side") === "credit"
        ? ("credit" as const)
        : ("debit" as const);
    const amount = sqlNumber(row, "amount");
    balance +=
      side === "debit"
        ? signed(account, amount, 0)
        : signed(account, 0, amount);
    const counters = sqlOptionalText(row, "counters");
    return {
      entryId: sqlText(row, "entry_id"),
      bookDate: sqlText(row, "book_date"),
      memo: sqlText(row, "memo"),
      subAccountCode: sqlOptionalText(row, "sub_account_code"),
      counterAccountCodes: counters === null ? [] : counters.split(",").sort(),
      side,
      amount,
      balance,
    };
  });
  return { accountCode: account.code, month, opening, rows, closing: balance };
}
