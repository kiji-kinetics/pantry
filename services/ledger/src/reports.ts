// The trial balance (残高試算表) and the account ledger (総勘定元帳) of one
// month. A balance is signed on the normal side of its account. An account of
// revenue or expense starts each business year at zero, and the profit of the
// earlier business years opens in the retained earnings account of the books
// (繰越利益剰余金, or 元入金 for a sole proprietor). The pack names the equity
// accounts that close the same way (事業主借 and 事業主貸 into 元入金). No
// entry moves them, so the balances agree in each year with no year-end entry.
import type {
  LedgerAccount,
  LedgerAccountLedger,
  LedgerBooks,
  LedgerTrialBalance,
} from "@kiji-kinetics/ledger-contracts";

import { ledgerPack } from "./packs/index.ts";
import { sqlNumber, sqlOptionalText, sqlRows, sqlText } from "./sql.ts";

/** The first month of the business year that holds `month`. */
function businessYearStart(books: LedgerBooks, month: string): string {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const startYear =
    monthNumber >= books.businessYearStartMonth ? year : year - 1;
  return `${startYear}-${String(books.businessYearStartMonth).padStart(2, "0")}`;
}

/**
 * Whether an account starts each business year at zero: revenue, expense, and
 * the equity accounts that the pack closes into retained earnings.
 */
function closesEachYear(books: LedgerBooks, account: LedgerAccount): boolean {
  return (
    account.kind === "revenue" ||
    account.kind === "expense" ||
    ledgerPack(books.pack).yearEndAccounts(books.form).includes(account.code)
  );
}

/** The first month whose lines count in the balance before `month`. */
function balanceFrom(
  books: LedgerBooks,
  account: LedgerAccount,
  month: string,
): string {
  return closesEachYear(books, account)
    ? businessYearStart(books, month)
    : "0000-00";
}

/**
 * The profit of the business years before the year of `month`: the revenue
 * less the expenses, and the balance of each equity account that closes each
 * year, as a credit balance. It opens in the retained earnings account.
 */
function earlierProfit(
  sql: SqlStorage,
  books: LedgerBooks,
  accounts: readonly LedgerAccount[],
  month: string,
): number {
  const codes = accounts
    .filter((each) => closesEachYear(books, each))
    .map((each) => each.code);
  if (codes.length === 0) return 0;
  const row = sqlRows(
    sql,
    `SELECT SUM(CASE WHEN side = 'credit' THEN amount ELSE -amount END) AS profit
     FROM ledger_line WHERE period < ? AND account_code IN (${codes.map(() => "?").join(", ")})`,
    businessYearStart(books, month),
    ...codes,
  )[0];
  return row === undefined ? 0 : sqlNumber(row, "profit");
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
  const profit = earlierProfit(sql, books, accounts, month);
  let debitTotal = 0;
  let creditTotal = 0;
  const rows = accounts.flatMap((account) => {
    const retained = account.code === books.retainedEarningsAccountCode;
    const total =
      totals.get(account.code) ??
      (retained && profit !== 0
        ? {
            before: [0, 0] as [number, number],
            month: [0, 0] as [number, number],
          }
        : undefined);
    if (total === undefined) return [];
    const opening =
      signed(account, ...total.before) +
      (retained ? signed(account, 0, profit) : 0);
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

/**
 * 総勘定元帳 of one account in one month; with a sub-account, its 補助元帳:
 * only the lines of that sub-account, from its own balance.
 */
export function accountLedger(
  sql: SqlStorage,
  books: LedgerBooks,
  accounts: readonly LedgerAccount[],
  account: LedgerAccount,
  month: string,
  subAccountCode: string | null = null,
): LedgerAccountLedger {
  // The sub-account filter: a null code matches each line.
  const sub = `(? IS NULL OR l.sub_account_code = ?)`;
  const before = sqlRows(
    sql,
    `SELECT SUM(CASE WHEN side = 'debit' THEN amount ELSE 0 END) AS debit,
       SUM(CASE WHEN side = 'credit' THEN amount ELSE 0 END) AS credit
     FROM ledger_line l
     WHERE l.account_code = ? AND l.period >= ? AND l.period < ? AND ${sub}`,
    account.code,
    balanceFrom(books, account, month),
    month,
    subAccountCode,
    subAccountCode,
  )[0]!;
  const opening =
    signed(account, sqlNumber(before, "debit"), sqlNumber(before, "credit")) +
    (account.code === books.retainedEarningsAccountCode &&
    subAccountCode === null
      ? signed(account, 0, earlierProfit(sql, books, accounts, month))
      : 0);
  let balance = opening;
  const rows = sqlRows(
    sql,
    `SELECT l.entry_id, l.side, l.amount, l.sub_account_code, e.book_date, e.memo,
       (SELECT group_concat(DISTINCT o.account_code) FROM ledger_line o
          WHERE o.entry_id = l.entry_id AND o.account_code != l.account_code) AS counters
     FROM ledger_line l JOIN ledger_entry e ON e.entry_id = l.entry_id
     WHERE l.account_code = ? AND l.period = ? AND ${sub}
     ORDER BY e.book_date, e.seq, l.line_no`,
    account.code,
    month,
    subAccountCode,
    subAccountCode,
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
