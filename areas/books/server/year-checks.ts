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

const ZERO_ACCOUNTS = ["suspense_payments", "cash_over_short"] as const;
const PURCHASE_EXPENSE_ACCOUNTS = ["supplies", "miscellaneous"] as const;
const DIRECTOR_PAY_ACCOUNT = "officer_pay";
const ENTERTAINMENT_ACCOUNT = "entertainment";
const BANK_ACCOUNT = "ordinary_deposits";
const LOAN_ACCOUNT = "loans_payable";
const ITEM_LIMIT = 50;
const ITEM_KEY_LIMIT = 120;

type CheckFacts = Readonly<{
  ledger: LedgerClient;
  booksId: string;
  state: SetUpState;
  year: LedgerYearRead;
  writeOff: LedgerDepreciationRead;
}>;

type YearBooks = CheckFacts &
  Readonly<{
    entries: readonly LedgerEntry[];
    balance: LedgerTrialBalance;
    lastMonth: LedgerPeriodRead;
    assets: readonly LedgerFixedAsset[];
    fixedEntries: readonly LedgerFixedEntry[];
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

function forMonths(amount: number, year: LedgerYearRead): number {
  return Math.floor((amount * year.months) / 12);
}

function closingOf(books: YearBooks, accountCode: string): number {
  return (
    books.balance.rows.find((row) => row.accountCode === accountCode)
      ?.closing ?? 0
  );
}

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
    ...writeOff.rows
      .filter((row) => row.limit > 0 && row.posted === null)
      .map((row) =>
        item("write_off_unposted", row.assetId, { limit: row.limit }),
      ),
  ];
}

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
  const paid = new Map<string, Map<string, number>>();
  for (const entry of books.entries)
    for (const line of entry.lines) {
      if (line.accountCode !== DIRECTOR_PAY_ACCOUNT) continue;
      const director = line.subAccountCode ?? entry.counterparty;
      const pay = paid.get(director) ?? new Map<string, number>();
      pay.set(
        entry.period,
        (pay.get(entry.period) ?? 0) +
          (line.side === "debit" ? line.amount : -line.amount),
      );
      paid.set(director, pay);
    }
  const items: BooksYearCheckItem[] = [];
  for (const [director, pay] of [...paid].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    const keyOf = (month: string) =>
      director === "" ? month : `${month} ${director}`.slice(0, ITEM_KEY_LIMIT);
    let regular: number | null = null;
    let owed = 0;
    for (const [index, month] of months.entries()) {
      const amount = pay.get(month) ?? 0;
      if (amount <= 0) {
        if (regular !== null) owed += regular;
        continue;
      }
      if (index < window || regular === null) {
        if (index > window && regular === null)
          items.push(
            item("director_pay", keyOf(month), {
              accountCode: DIRECTOR_PAY_ACCOUNT,
              amount,
              ruleKey: "corporate.director_pay.change_window_months",
            }),
          );
        regular = amount;
        owed = 0;
        continue;
      }
      const late = amount === regular + owed;
      owed = 0;
      if (amount === regular || late) continue;
      const rise = amount - regular;
      const afterWindow = index > window;
      items.push(
        item("director_pay", keyOf(month), {
          accountCode: DIRECTOR_PAY_ACCOUNT,
          amount,
          limit: regular,
          incomeEffect: afterWindow && rise > 0 ? rise : null,
          ruleKey: "corporate.director_pay.change_window_months",
        }),
      );
      if (!afterWindow || rise < 0) regular = amount;
    }
  }
  return items;
}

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
