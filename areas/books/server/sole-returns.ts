// The return of a sole proprietor (Plan 113 phase 9). The calculation is in
// the contract (`sole-return.ts`); this module reads what it starts from: the
// balances at the end of the year, each entry posted in the year, the assets
// with their write-off and the facts that a person typed. It is a
// calculation on read and stores nothing.
import type { LedgerEntry } from "@kiji-kinetics/ledger-contracts";
import {
  soleReturn,
  type SoleYearInputs,
} from "@kiji-kinetics/area-books-contract/ui/sole-return";
import type { BooksReturnView } from "@kiji-kinetics/area-books-contract/ui/tax-return";

import { readYearFacts } from "./data/year-facts";
import { failure, type BooksResult, type BooksScope } from "./ledger-scope";
import { readYearAssets } from "./year-assets";
import { bindBooksYear, readYearEntries } from "./year-books";

/** The source of the entry that the setup of the books posts. */
const OPENING_SOURCE = "opening";
const TRANSFERS = "transfers_to_other_accounts";
const OWNER_DRAWINGS = "owner_drawings";
const REDUCED_SALES = new Set(["sales_8_reduced", "sales_return_8_reduced"]);
const REDUCED_PURCHASES = new Set([
  "purchase_8_reduced",
  "purchase_return_8_reduced",
]);

type Totals = Record<string, number>;

function add(totals: Totals, code: string, amount: number): void {
  totals[code] = (totals[code] ?? 0) + amount;
}

/**
 * 家事消費等 of one entry: the part of its 他勘定振替高 (a credit) that its
 * 事業主貸 (a debit) takes, with the sign of a reversal.
 */
function householdUseOf(entry: LedgerEntry): number {
  const signed = (code: string) =>
    entry.lines.reduce(
      (total, line) =>
        line.accountCode === code
          ? total + (line.side === "debit" ? line.amount : -line.amount)
          : total,
      0,
    );
  const transferred = -signed(TRANSFERS);
  const drawn = signed(OWNER_DRAWINGS);
  return Math.sign(transferred) === Math.sign(drawn)
    ? Math.sign(transferred) * Math.min(Math.abs(transferred), Math.abs(drawn))
    : 0;
}

/** The sums of a year from its posted entries; each amount is debit positive. */
function yearFlows(entries: readonly LedgerEntry[]) {
  const flows: Totals = {};
  const sales = new Map<number, number>();
  const purchases = new Map<number, number>();
  let salesReduced = 0;
  let purchasesReduced = 0;
  let householdUse = 0;
  for (const entry of entries) {
    if (entry.source.kind === OPENING_SOURCE) continue;
    const month = Number(entry.period.slice(5, 7));
    householdUse += householdUseOf(entry);
    for (const line of entry.lines) {
      const amount = line.side === "debit" ? line.amount : -line.amount;
      add(flows, line.accountCode, amount);
      if (line.accountCode === "sales") {
        sales.set(month, (sales.get(month) ?? 0) - amount);
        if (REDUCED_SALES.has(line.taxCategory)) salesReduced -= amount;
      }
      if (line.accountCode === "purchases") {
        purchases.set(month, (purchases.get(month) ?? 0) + amount);
        if (REDUCED_PURCHASES.has(line.taxCategory)) purchasesReduced += amount;
      }
    }
  }
  const monthly = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    sales: sales.get(index + 1) ?? 0,
    purchases: purchases.get(index + 1) ?? 0,
  }));
  return { flows, monthly, salesReduced, purchasesReduced, householdUse };
}

function unsupported(year: string): BooksReturnView {
  return {
    year,
    kind: "income_tax",
    state: "out_of_scope",
    reason: "form_not_supported",
    forms: [],
    totals: [],
    dueDate: null,
  };
}

/** The return of a sole proprietor for one calendar year; it writes nothing. */
export async function readSoleReturn(
  scope: BooksScope,
  year: string,
): Promise<BooksResult<BooksReturnView>> {
  const bound = await bindBooksYear(scope, year);
  if (!bound.ok) return bound;
  const { ledger, booksId, state, year: business } = bound.value;
  const { books, accounts } = state;
  // A company files the corporate return; the income tax of a sole
  // proprietor is for a calendar year, so its books start the year in January.
  if (books.form !== "sole_proprietor" || books.businessYearStartMonth !== 1)
    return { ok: true, value: unsupported(year) };
  const [balance, entries, assets, stored] = await Promise.all([
    ledger.trialBalance(booksId, business.lastMonth),
    readYearEntries(ledger, booksId, business, "posted"),
    readYearAssets(ledger, booksId, books, business),
    readYearFacts(scope.db, scope.organisationId, year),
  ]);
  if (!balance.ok) return { ok: false, error: failure(balance) };
  if (!entries.ok) return entries;
  if (!assets.ok) return assets;
  const sums = yearFlows(entries.value);
  // The balances at the end, debit positive; the start is the end less the
  // entries of the year after the opening entry.
  const closing: Totals = {};
  const opening: Totals = {};
  for (const account of accounts) {
    if (account.kind === "revenue" || account.kind === "expense") continue;
    const row = balance.value.rows.find(
      (each) => each.accountCode === account.code,
    );
    const signed = row?.closing ?? 0;
    const amount = account.normalSide === "debit" ? signed : -signed;
    closing[account.code] = amount;
    opening[account.code] = amount - (sums.flows[account.code] ?? 0);
  }
  const inputs: SoleYearInputs = {
    year,
    firstMonth: business.firstMonth,
    lastMonth: business.lastMonth,
    months: business.months,
    accounts: accounts.map(({ code, nameJa, kind }) => ({
      code,
      nameJa,
      kind,
    })),
    opening,
    closing,
    flows: Object.fromEntries(
      Object.entries(sums.flows).filter(([code]) => {
        const kind = accounts.find((each) => each.code === code)?.kind;
        return kind === "revenue" || kind === "expense";
      }),
    ),
    householdUse: sums.householdUse,
    monthly: sums.monthly,
    salesReduced: sums.salesReduced,
    purchasesReduced: sums.purchasesReduced,
    assets: assets.value.rows,
    route: stored.facts.sole.route,
  };
  return { ok: true, value: soleReturn(inputs) };
}
