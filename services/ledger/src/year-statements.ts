// The statements of a business year (Plan 113 phase 2): the balance sheet at
// its end, the profit and loss of its months and the changes of each equity
// account. Each line is a sum of accounts in the layout of the pack. No
// entry closes a year (reports.ts), so the profit of the year is added to
// the retained earnings line here, and the balance sheet balances in an open
// year too.
import type {
  LedgerAccount,
  LedgerBooks,
  LedgerSide,
  LedgerStatementLayout,
  LedgerStatementLayoutLine,
  LedgerStatementLine,
  LedgerStatements,
  LedgerYear,
} from "@kiji-kinetics/ledger-contracts";

import { trialBalance } from "./reports.ts";

/** A balance signed on the normal side of its account, on `side`. */
function onSide(account: LedgerAccount, balance: number, side: LedgerSide) {
  return account.normalSide === side ? balance : -balance;
}

function statementLines(
  layout: readonly LedgerStatementLayoutLine[],
  accounts: readonly LedgerAccount[],
  closing: ReadonlyMap<string, number>,
  named: ReadonlySet<string>,
  netIncome: number,
): LedgerStatementLine[] {
  const amounts = new Map<string, number>();
  return layout.map((each): LedgerStatementLine => {
    const head = {
      code: each.code,
      nameJa: each.nameJa,
      nameEn: each.nameEn,
      depth: each.depth,
    };
    if (each.kind === "heading")
      return { ...head, kind: "heading", amount: null, accounts: [] };
    if (each.kind === "total") {
      const sum = (codes: readonly string[]) =>
        codes.reduce((total, code) => total + (amounts.get(code) ?? 0), 0);
      const amount = sum(each.plus) - sum(each.minus ?? []);
      amounts.set(each.code, amount);
      return { ...head, kind: "total", amount, accounts: [] };
    }
    const parts = accounts
      .filter(
        (account) =>
          each.accounts.includes(account.code) ||
          (each.rest === account.kind && !named.has(account.code)),
      )
      .map((account) => ({
        accountCode: account.code,
        amount: onSide(account, closing.get(account.code) ?? 0, each.side),
      }))
      .filter((part) => part.amount !== 0);
    const amount =
      parts.reduce((total, part) => total + part.amount, 0) +
      (each.netIncome === true
        ? each.side === "credit"
          ? netIncome
          : -netIncome
        : 0);
    amounts.set(each.code, amount);
    return { ...head, kind: "line", amount, accounts: parts };
  });
}

function amountOf(lines: readonly LedgerStatementLine[], code: string) {
  return lines.find((each) => each.code === code)?.amount ?? 0;
}

/** The statements of `year` from the books as they are now. */
export function yearStatements(
  sql: SqlStorage,
  books: LedgerBooks,
  accounts: readonly LedgerAccount[],
  year: LedgerYear,
  layout: LedgerStatementLayout,
): LedgerStatements {
  const first = trialBalance(sql, books, accounts, year.firstMonth);
  const last = trialBalance(sql, books, accounts, year.lastMonth);
  const opening = new Map(
    first.rows.map((row) => [row.accountCode, row.opening]),
  );
  const closing = new Map(
    last.rows.map((row) => [row.accountCode, row.closing]),
  );
  // An account that a line of either statement names is not in a `rest`.
  const named = new Set(
    [...layout.balanceSheet, ...layout.incomeStatement].flatMap((each) =>
      each.kind === "accounts" ? each.accounts : [],
    ),
  );
  const incomeStatement = statementLines(
    layout.incomeStatement,
    accounts,
    closing,
    named,
    0,
  );
  const netIncome = amountOf(incomeStatement, layout.netIncomeLine);
  const balanceSheet = statementLines(
    layout.balanceSheet,
    accounts,
    closing,
    named,
    netIncome,
  );
  const equity = accounts
    .filter((account) => account.kind === "equity")
    .map((account) => {
      const profit =
        account.code === books.retainedEarningsAccountCode ? netIncome : 0;
      const start = onSide(account, opening.get(account.code) ?? 0, "credit");
      const end =
        onSide(account, closing.get(account.code) ?? 0, "credit") + profit;
      return {
        accountCode: account.code,
        opening: start,
        change: end - start - profit,
        netIncome: profit,
        closing: end,
      };
    });
  return {
    year,
    balanceSheet,
    incomeStatement,
    equity,
    netIncome,
    totalAssets: amountOf(balanceSheet, layout.totalAssetsLine),
  };
}
