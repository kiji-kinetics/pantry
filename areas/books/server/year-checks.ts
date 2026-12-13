// The checks of the year end (Plan 113, design 2). A check reads the books
// and the rule table and gives items; a check that finds nothing gives
// none. The first three are steps that the close needs. Each other check is
// a rule of the books or of the tax law, with the row of the rule table that
// it reads: no rate and no limit is a number in this file. No check exists
// only to raise a shop's tax: an item that the law lets a person decide is
// not blocking, and the person can accept it.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerLastDay,
  ledgerNextMonth,
  type LedgerDepreciationRead,
  type LedgerEntry,
  type LedgerFixedAsset,
  type LedgerFixedEntry,
  type LedgerPeriodRead,
  type LedgerTrialBalance,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import type { BooksYearCheckItem } from "@kiji-kinetics/area-books-contract/ui/year-end";

import { failure, type BooksResult } from "./ledger-scope";
import type { SetUpState } from "./receipts";
import { readYearEntries } from "./year-books";

/**
 * The accounts that hold no balance at a year end: money that left with no
 * account yet (仮払金), and the cash difference that each month close
 * empties (現金過不足).
 */
const ZERO_ACCOUNTS = ["suspense_payments", "cash_over_short"] as const;
/** The expense accounts where a purchase can be an asset (消耗品費, 雑費). */
const PURCHASE_EXPENSE_ACCOUNTS = ["supplies", "miscellaneous"] as const;
const DIRECTOR_PAY_ACCOUNT = "officer_pay";
const ENTERTAINMENT_ACCOUNT = "entertainment";
/** The accounts whose balance a paper of the bank proves. */
const BANK_ACCOUNT = "ordinary_deposits";
const LOAN_ACCOUNT = "loans_payable";
/** A check shows at most this many items. */
const ITEM_LIMIT = 50;

type CheckFacts = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
  year: LedgerYearRead;
  writeOff: LedgerDepreciationRead;
}>;

/** What the checks read from the engine, one time. */
type YearBooks = CheckFacts &
  Readonly<{
    /** Each live entry of the months of the year. */
    entries: readonly LedgerEntry[];
    balance: LedgerTrialBalance;
    lastMonth: LedgerPeriodRead;
    assets: readonly LedgerFixedAsset[];
    fixedEntries: readonly LedgerFixedEntry[];
    /** The profit of each closed year before this one, the oldest first. */
    earlierProfits: readonly number[];
  }>;

function item(
  check: BooksYearCheckItem["check"],
  key: string,
  more: Partial<Omit<BooksYearCheckItem, "check" | "key">> = {},
): BooksYearCheckItem {
  return {
    check,
    key,
    blocking: false,
    accountCode: null,
    amount: null,
    limit: null,
    incomeEffect: null,
    entryIds: [],
    ruleKey: null,
    ...more,
  };
}

/** The value of a row of the rule table for a company or a sole proprietor. */
function ruleValue(
  books: Pick<YearBooks, "state">,
  key: string,
  date: string,
): number | undefined {
  const row = taxRuleOn(JP_TAX_RULES_2026, key, date);
  return row !== undefined && row.forms.includes(books.state.books.form)
    ? row.value
    : undefined;
}

/** A yearly amount of the rule table for the months of this year. */
function forMonths(amount: number, year: LedgerYearRead): number {
  return Math.floor((amount * year.months) / 12);
}

function closingOf(books: YearBooks, accountCode: string): number {
  return (
    books.balance.rows.find((row) => row.accountCode === accountCode)
      ?.closing ?? 0
  );
}

/** The steps that the close needs: the months, the drafts and the write-off. */
function stepItems({ year, writeOff }: YearBooks): BooksYearCheckItem[] {
  return [
    ...year.openMonths.map((month) =>
      item("months_open", month, { blocking: true }),
    ),
    ...(year.waitingDrafts > 0
      ? [
          item("drafts_waiting", year.year, {
            blocking: true,
            amount: year.waitingDrafts,
          }),
        ]
      : []),
    // An asset with a limit and no entry of the year. The shop may post
    // less than the limit, so the person can accept the item.
    ...writeOff.rows
      .filter((row) => row.limit > 0 && row.posted === null)
      .map((row) =>
        item("write_off_unposted", row.assetId, { limit: row.limit }),
      ),
  ];
}

/** An account that must be zero at the year end is not zero. */
function zeroAccountItems(books: YearBooks): BooksYearCheckItem[] {
  return books.balance.rows
    .filter(
      (row) =>
        ZERO_ACCOUNTS.some((code) => code === row.accountCode) &&
        row.closing !== 0,
    )
    .map((row) =>
      item("zero_accounts", row.accountCode, {
        blocking: true,
        accountCode: row.accountCode,
        amount: row.closing,
      }),
    );
}

/**
 * A purchase at or above the limit of an expense of the year is on an
 * expense account, and no asset names its entry. Under the small-company
 * limit the cost can stay an expense of the year, but only an asset on the
 * list gets that rule in the return; from that limit on it is an asset.
 */
function assetLimitItems(books: YearBooks): BooksYearCheckItem[] {
  const named = new Set(books.assets.map((each) => each.sourceEntryId));
  const items: BooksYearCheckItem[] = [];
  for (const entry of books.entries) {
    if (named.has(entry.entryId)) continue;
    const limit = ruleValue(books, "assets.expense.cost_limit", entry.bookDate);
    if (limit === undefined) continue;
    for (const line of entry.lines) {
      if (
        line.side !== "debit" ||
        line.amount < limit ||
        !PURCHASE_EXPENSE_ACCOUNTS.some((code) => code === line.accountCode)
      )
        continue;
      items.push(
        item("asset_limits", `${entry.entryId}.${line.lineNo}`, {
          accountCode: line.accountCode,
          amount: line.amount,
          limit:
            ruleValue(
              books,
              "assets.small_company.cost_limit",
              entry.bookDate,
            ) ?? limit,
          entryIds: [entry.entryId],
          ruleKey: "assets.expense.cost_limit",
        }),
      );
    }
  }
  return items;
}

/**
 * The regular pay of the directors changed outside the window of the law.
 * The books give the total of each month. A change of the first months is
 * the change of the yearly meeting; a rise after that is not deductible for
 * the part above the pay before it, in each month after it (the answer of
 * the tax agency in the row of the rule table). A cut after the window has
 * no amount here: the person reads the row and decides.
 */
export function directorPayItems(
  books: Pick<YearBooks, "state" | "entries"> &
    Readonly<{ year: Pick<LedgerYearRead, "firstMonth" | "lastMonth"> }>,
): BooksYearCheckItem[] {
  const { year } = books;
  const window = ruleValue(
    books,
    "corporate.director_pay.change_window_months",
    `${year.firstMonth}-01`,
  );
  if (window === undefined) return [];
  const months: string[] = [];
  for (
    let month = year.firstMonth;
    month <= year.lastMonth;
    month = ledgerNextMonth(month)
  )
    months.push(month);
  const paid = new Map<string, number>();
  for (const entry of books.entries)
    for (const line of entry.lines)
      if (line.accountCode === DIRECTOR_PAY_ACCOUNT)
        paid.set(
          entry.period,
          (paid.get(entry.period) ?? 0) +
            (line.side === "debit" ? line.amount : -line.amount),
        );
  const items: BooksYearCheckItem[] = [];
  // The pay of the month after the window is the pay that the meeting set.
  let regular = paid.get(months[Math.min(window, months.length - 1)]!) ?? 0;
  for (const [index, month] of months.entries()) {
    const amount = paid.get(month) ?? 0;
    if (index <= window || amount === regular) continue;
    const rise = amount - regular;
    items.push(
      item("director_pay", month, {
        accountCode: DIRECTOR_PAY_ACCOUNT,
        amount,
        limit: regular,
        incomeEffect: rise > 0 ? rise : null,
        ruleKey: "corporate.director_pay.change_window_months",
      }),
    );
    // A cut stays as the new regular pay; a rise does not move it.
    if (rise < 0) regular = amount;
  }
  return items;
}

/** The entertainment costs of the year pass the yearly limit of a small company. */
function entertainmentItems(books: YearBooks): BooksYearCheckItem[] {
  const limit = ruleValue(
    books,
    "corporate.entertainment.fixed_limit",
    `${books.year.firstMonth}-01`,
  );
  const total = closingOf(books, ENTERTAINMENT_ACCOUNT);
  if (limit === undefined || total <= forMonths(limit, books.year)) return [];
  return [
    item("entertainment", books.year.year, {
      accountCode: ENTERTAINMENT_ACCOUNT,
      amount: total,
      limit: forMonths(limit, books.year),
      incomeEffect: total - forMonths(limit, books.year),
      ruleKey: "corporate.entertainment.fixed_limit",
    }),
  ];
}

/**
 * A balance with no proof at the year end. The proof of the last month's
 * close names the balances that the shop counted. A bank balance that it
 * does not name needs the paper of the bank; a loan needs the balance of
 * its repayment schedule.
 */
function unprovedBalanceItems(books: YearBooks): BooksYearCheckItem[] {
  const proved = new Set(
    (books.lastMonth.proof?.balances ?? []).map((each) => each.accountCode),
  );
  const items: BooksYearCheckItem[] = [];
  const bank = closingOf(books, BANK_ACCOUNT);
  if (bank !== 0 && !proved.has(BANK_ACCOUNT))
    items.push(
      item("unproved_balances", BANK_ACCOUNT, {
        accountCode: BANK_ACCOUNT,
        amount: bank,
      }),
    );
  const loan = closingOf(books, LOAN_ACCOUNT);
  const yearEnd = ledgerLastDay(books.year.lastMonth);
  // The balance of each schedule after its last payment of the year.
  const scheduled = books.fixedEntries
    .filter((each) => each.debit.accountCode === LOAN_ACCOUNT)
    .map(
      (each) =>
        each.schedule.filter((row) => row.date <= yearEnd).at(-1)?.balance,
    );
  const expected = scheduled.every((each) => each !== undefined)
    ? scheduled.reduce<number>((sum, each) => sum + (each ?? 0), 0)
    : null;
  if (loan !== 0 && !proved.has(LOAN_ACCOUNT) && loan !== expected)
    items.push(
      item("unproved_balances", LOAN_ACCOUNT, {
        accountCode: LOAN_ACCOUNT,
        amount: loan,
        limit: scheduled.length === 0 ? null : expected,
      }),
    );
  return items;
}

/**
 * A tax category that does not fit its account: a purchase category on a
 * revenue account, a sales category on an expense account, a taxable
 * category on a liability or an equity account, or a taxable purchase on an
 * expense account that the chart keeps outside the tax, such as wages.
 */
function taxCategoryItems(books: YearBooks): BooksYearCheckItem[] {
  const { accounts, taxCategories } = books.state;
  const groupOf = (code: string | null) =>
    taxCategories.find((each) => each.code === code);
  const items: BooksYearCheckItem[] = [];
  for (const entry of books.entries)
    for (const line of entry.lines) {
      const account = accounts.find((each) => each.code === line.accountCode);
      const category = groupOf(line.taxCategory);
      if (account === undefined || category === undefined) continue;
      const sales =
        category.group === "sales" || category.group === "sales_return";
      const purchase =
        category.group === "purchase" || category.group === "purchase_return";
      const taxable = (sales || purchase) && category.ratePercent > 0;
      const untaxedAccount =
        groupOf(account.defaultTaxCategory)?.group === "outside";
      const wrong =
        (account.kind === "revenue" && purchase) ||
        (account.kind === "expense" && sales) ||
        ((account.kind === "liability" || account.kind === "equity") &&
          taxable) ||
        (account.kind === "expense" && untaxedAccount && taxable);
      if (wrong)
        items.push(
          item("tax_categories", `${entry.entryId}.${line.lineNo}`, {
            accountCode: line.accountCode,
            amount: line.amount,
            entryIds: [entry.entryId],
          }),
        );
    }
  return items;
}

/**
 * A loss of an earlier year that the return of this year can use: the
 * losses of the closed years that the law still carries, less the profits
 * since. The return of phase 5 calculates the exact amount.
 */
function lossCarryForwardItems(books: YearBooks): BooksYearCheckItem[] {
  const years = ruleValue(
    books,
    "corporate.loss.carry_forward_years",
    `${books.year.firstMonth}-01`,
  );
  if (years === undefined) return [];
  let open = 0;
  for (const profit of books.earlierProfits.slice(-years))
    open = Math.max(0, open - profit);
  return open === 0
    ? []
    : [
        item("loss_carry_forward", books.year.year, {
          amount: open,
          ruleKey: "corporate.loss.carry_forward_years",
        }),
      ];
}

/** Each item of each check of a business year, in the order of the checks. */
export async function yearCheckItems(
  facts: CheckFacts,
): Promise<BooksResult<BooksYearCheckItem[]>> {
  const { ledger, booksId, year } = facts;
  const [entries, balance, lastMonth, assets, fixedEntries, years] =
    await Promise.all([
      readYearEntries(ledger, booksId, year, "live"),
      ledger.trialBalance(booksId, year.lastMonth),
      ledger.readPeriod(booksId, year.lastMonth),
      ledger.listFixedAssets(booksId),
      ledger.listFixedEntries(booksId),
      ledger.listYears(booksId),
    ]);
  if (!entries.ok) return entries;
  if (!balance.ok) return { ok: false, error: failure(balance) };
  if (!lastMonth.ok) return { ok: false, error: failure(lastMonth) };
  if (!assets.ok) return { ok: false, error: failure(assets) };
  if (!fixedEntries.ok) return { ok: false, error: failure(fixedEntries) };
  if (!years.ok) return { ok: false, error: failure(years) };
  const books: YearBooks = {
    ...facts,
    entries: entries.value,
    balance: balance.value,
    lastMonth: lastMonth.value,
    assets: assets.value.fixedAssets,
    fixedEntries: fixedEntries.value.fixedEntries,
    earlierProfits: years.value.years
      .filter((each) => each.year < year.year && each.proof !== null)
      .map((each) => each.proof!.netIncome)
      .reverse(),
  };
  const company = facts.state.books.form === "company";
  return {
    ok: true,
    value: [
      stepItems(books),
      zeroAccountItems(books),
      assetLimitItems(books),
      company ? directorPayItems(books) : [],
      company ? entertainmentItems(books) : [],
      unprovedBalanceItems(books),
      taxCategoryItems(books),
      company ? lossCarryForwardItems(books) : [],
    ].flatMap((items) => items.slice(0, ITEM_LIMIT)),
  };
}
