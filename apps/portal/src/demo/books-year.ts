import {
  jpStatementLayout,
  ledgerBusinessYear,
  ledgerBusinessYears,
  ledgerDepreciationRows,
  ledgerDepreciationTermsOf,
  ledgerNextMonth,
  ledgerPreviousMonth,
  type LedgerAccount,
  type LedgerBooks,
  type LedgerDepreciationRow,
  type LedgerEntry,
  type LedgerStatementLayoutLine,
  type LedgerStatementLine,
  type LedgerStatements,
  type LedgerTaxCategory,
  type LedgerYearRead,
} from "@kiji-kinetics/ledger-contracts";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  booksAssetOptions,
  booksAssetUseYear,
  booksSmallAssetLimit,
  type BooksAssetRow,
  type BooksAssetRule,
  type BooksAssetsView,
} from "@kiji-kinetics/area-books-contract/ui/assets";
import type { AssetReturnAsset } from "@kiji-kinetics/area-books-contract/ui/asset-return";
import type { ReturnAssetRow } from "@kiji-kinetics/area-books-contract/ui/company-return";
import { JP_ASSET_CLASSES } from "@kiji-kinetics/area-books-contract/ui/tax-depreciation-jp";
import {
  booksTaxDates,
  type BooksTaxDatesView,
} from "@kiji-kinetics/area-books-contract/ui/tax-dates";
import type {
  BooksYearCheckItem,
  BooksYearView,
} from "@kiji-kinetics/area-books-contract/ui/year-end";

import { demoText } from "./language";

/*
 * The year end of the demo's books (Plan 113 phase 2): the Assets sheet and
 * the Year sheet of the café company. The shop bought a deck oven, an
 * espresso machine and a cooled showcase in the first months of the books,
 * each with another write-off rule, and a dough sheeter in the month of
 * today that no asset names yet. The write-off of each asset comes from the
 * functions of the contracts, so the demo shows the figures that the books
 * calculate. The year is open: its months are not all closed.
 */

const TEXT = demoText(
  defineMessages({
    en: {
      oven: "Deck oven",
      espresso: "Espresso machine",
      showcase: "Cooled showcase",
      sheeter: "Dough sheeter",
    },
    ja: {
      oven: "デッキオーブン",
      espresso: "エスプレッソマシン",
      showcase: "冷蔵ショーケース",
      sheeter: "パイシーター",
    },
  }),
);

/**
 * A purchase of the shop on an asset account. `monthsIn` counts from the
 * first month of the books. A purchase with a class is a fixed asset with
 * that write-off rule; one with no class waits on the Assets sheet.
 */
type AssetPurchase = Readonly<{
  key: string;
  name: string;
  monthsIn: number;
  day: number;
  accountCode: string;
  cost: number;
  asset: Readonly<{ classCode: string; rule: BooksAssetRule }> | null;
}>;

const PURCHASES: readonly AssetPurchase[] = [
  {
    key: "oven",
    name: TEXT.oven,
    monthsIn: 0,
    day: 5,
    accountCode: "machinery",
    cost: 1_320_000,
    asset: {
      classCode: "machinery_food_production",
      rule: "declining_balance",
    },
  },
  {
    key: "espresso",
    name: TEXT.espresso,
    monthsIn: 0,
    day: 12,
    accountCode: "machinery",
    cost: 385_000,
    asset: { classCode: "machinery_restaurant", rule: "small_company" },
  },
  {
    key: "showcase",
    name: TEXT.showcase,
    monthsIn: 1,
    day: 8,
    accountCode: "lump_sum_assets",
    cost: 165_000,
    asset: { classCode: "tool_showcase_cooled", rule: "three_year" },
  },
  {
    key: "sheeter",
    name: TEXT.sheeter,
    monthsIn: 3,
    day: 2,
    accountCode: "machinery",
    cost: 298_000,
    asset: null,
  },
];

function dateOf(purchase: AssetPurchase, firstMonth: string): string {
  let month = firstMonth;
  for (let step = 0; step < purchase.monthsIn; step += 1)
    month = ledgerNextMonth(month);
  return `${month}-${String(purchase.day).padStart(2, "0")}`;
}

/** The source id of the entry of a purchase: the Assets sheet finds it by this. */
function sourceOf(purchase: AssetPurchase): string {
  return `asset-${purchase.key}`;
}

/** The purchases to today, for the entries of the demo books. */
export function demoAssetPurchases(
  firstMonth: string,
  today: string,
): readonly Readonly<{
  bookDate: string;
  memo: string;
  sourceId: string;
  accountCode: string;
  amount: number;
}>[] {
  return PURCHASES.map((purchase) => ({
    bookDate: dateOf(purchase, firstMonth),
    memo: purchase.name,
    sourceId: sourceOf(purchase),
    accountCode: purchase.accountCode,
    amount: purchase.cost,
  })).filter((each) => each.bookDate <= today);
}

/** The demo's books as the year end reads them. */
export type DemoYearBooks = Readonly<{
  books: LedgerBooks;
  accounts: readonly LedgerAccount[];
  taxCategories: readonly LedgerTaxCategory[];
  entries: readonly LedgerEntry[];
  /**
   * The balance of each account at the start and the end of a month, on the
   * normal side of the account.
   */
  balances: (month: string) => readonly Readonly<{
    accountCode: string;
    opening: number;
    closing: number;
  }>[];
  /** The first month that is not closed. */
  firstOpenMonth: string;
  /** The count of the rows that wait in the journal. */
  waitingDrafts: number;
  today: string;
}>;

function yearRead(demo: DemoYearBooks, year: string): LedgerYearRead {
  const business = ledgerBusinessYear(demo.books, year);
  const openMonths: string[] = [];
  for (
    let month = business.firstMonth;
    month <= business.lastMonth;
    month = ledgerNextMonth(month)
  )
    if (month >= demo.firstOpenMonth) openMonths.push(month);
  const thisMonth = demo.today.slice(0, 7);
  return {
    ...business,
    state: "open",
    closedAt: null,
    closedBy: null,
    proof: null,
    ended: business.lastMonth < thisMonth,
    openMonths,
    waitingDrafts:
      thisMonth >= business.firstMonth && thisMonth <= business.lastMonth
        ? demo.waitingDrafts
        : 0,
  };
}

/** One asset of the demo in a business year: its terms and its write-off. */
type DemoWriteOff = Readonly<{
  purchase: AssetPurchase;
  asset: NonNullable<AssetPurchase["asset"]>;
  /** The day that the shop got the asset, which is its first day of use. */
  date: string;
  lifeYears: number | null;
  terms: ReturnType<typeof ledgerDepreciationTermsOf>;
  /** Undefined when the asset has no write-off in the year. */
  row: LedgerDepreciationRow | undefined;
}>;

/** The write-off of each asset of the demo in a business year. */
function writeOffs(demo: DemoYearBooks, year: string): DemoWriteOff[] {
  const { books } = demo;
  return PURCHASES.flatMap((purchase): DemoWriteOff[] => {
    const { asset } = purchase;
    const date = dateOf(purchase, books.firstMonth);
    if (asset === null || date > demo.today) return [];
    const option = booksAssetOptions({
      form: books.form,
      classCode: asset.classCode,
      cost: purchase.cost,
      acquiredOn: date,
      inUseOn: date,
      year: ledgerBusinessYear(books, date.slice(0, 7)),
      smallAssetTotal: 0,
    }).find((each) => each.rule === asset.rule);
    if (option === undefined || option.terms === null) return [];
    const terms = ledgerDepreciationTermsOf(option.terms);
    // The years from the first use on, each with no write-off posted yet.
    const years = ledgerBusinessYears(books, year).filter(
      (each) => each.lastMonth >= date.slice(0, 7),
    );
    const row = ledgerDepreciationRows(
      terms,
      years.map((each) => ({ ...each, posted: null })),
    )[years.findIndex((each) => each.year === year)];
    return [{ purchase, asset, date, lifeYears: option.lifeYears, terms, row }];
  });
}

/**
 * The fixed assets of the demo as the books hold them, for the return of
 * depreciable assets: each one that the shop has got by today.
 */
export function demoFixedAssets(
  demo: DemoYearBooks,
  year: string,
): AssetReturnAsset[] {
  return writeOffs(demo, year).map(
    ({ purchase, asset, date, lifeYears, terms }, index) => ({
      seq: index + 1,
      name: purchase.name,
      classCode: asset.classCode,
      ruleCode: asset.rule,
      acquiredOn: date,
      lifeYears,
      retiredOn: null,
      terms: { cost: terms.cost },
      asset: { accountCode: purchase.accountCode },
    }),
  );
}

/** Each asset of the demo with its write-off in a business year. */
function assetRows(demo: DemoYearBooks, year: string): BooksAssetRow[] {
  return writeOffs(demo, year).map(
    ({ purchase, asset, date, lifeYears, row }) => ({
      assetId: `ast_${purchase.key}`,
      name: purchase.name,
      classCode: asset.classCode,
      rule: asset.rule,
      acquiredOn: date,
      inUseOn: date,
      cost: purchase.cost,
      lifeYears,
      state: "in_use",
      retiredOn: null,
      writeOff:
        row === undefined
          ? null
          : {
              openingBookValue: row.openingBookValue,
              limit: row.limit,
              posted: null,
              entryId: null,
              closingBookValue: row.closingBookValue,
            },
    }),
  );
}

/**
 * Each asset of the demo as a row of the write-off sheets of the corporate
 * tax return (別表十六). The year has posted no write-off yet.
 */
export function demoCompanyAssets(
  demo: DemoYearBooks,
  year: string,
): ReturnAssetRow[] {
  return writeOffs(demo, year).flatMap((each): ReturnAssetRow[] => {
    const { purchase, asset, date, terms, row } = each;
    if (row === undefined) return [];
    const { rateNumerator, rateDenominator } = row;
    const { openingBookValue, limit, adjustedAmount, guaranteeAmount } = row;
    return [
      {
        name: purchase.name,
        classNameJa:
          JP_ASSET_CLASSES.find((found) => found.code === asset.classCode)
            ?.nameJa ?? "",
        rule: asset.rule,
        method: terms.method,
        cost: purchase.cost,
        lifeYears: each.lifeYears,
        acquiredOn: date,
        inUseOn: date,
        useYear: booksAssetUseYear(demo.books, date),
        openingBookValue,
        limit,
        posted: 0,
        ratePerMille:
          rateNumerator === null || rateDenominator === null
            ? null
            : Math.round((rateNumerator * 1000) / rateDenominator),
        adjustedAmount,
        guaranteeAmount,
        revisedBase: row.revisedBase,
        guaranteePer100k: terms.guaranteePer100k,
        revisedRatePerMille: terms.revisedRatePerMille,
      },
    ];
  });
}

/** The Assets sheet of a business year of the demo. */
export function demoAssets(demo: DemoYearBooks, year: string): BooksAssetsView {
  const read = yearRead(demo, year);
  const rows = assetRows(demo, year);
  const waiting = new Set(
    PURCHASES.filter((each) => each.asset === null).map(sourceOf),
  );
  return {
    form: demo.books.form,
    year: {
      year: read.year,
      firstMonth: read.firstMonth,
      lastMonth: read.lastMonth,
      months: read.months,
      state: read.state,
      ended: read.ended,
    },
    assets: rows,
    purchases: demo.entries
      .filter((entry) => waiting.has(entry.source.id))
      .map((entry) => {
        const line = entry.lines.find((each) => each.side === "debit");
        return {
          entryId: entry.entryId,
          bookDate: entry.bookDate,
          memo: entry.memo,
          counterparty: entry.counterparty,
          accountCode: line?.accountCode ?? "",
          amount: line?.amount ?? 1,
        };
      }),
    smallAssetTotal: rows
      .filter(
        (each) =>
          each.rule === "small_company" &&
          each.inUseOn.slice(0, 7) >= read.firstMonth &&
          each.inUseOn.slice(0, 7) <= read.lastMonth,
      )
      .reduce((sum, each) => sum + each.cost, 0),
    smallAssetLimit: booksSmallAssetLimit(demo.books.form, read) ?? null,
  };
}

/**
 * The lines of one statement: each line of the layout is the sum of its
 * accounts on its side, and a total adds the lines before it.
 */
function statementLines(
  layout: readonly LedgerStatementLayoutLine[],
  demo: DemoYearBooks,
  closing: ReadonlyMap<string, number>,
  netIncome: number,
): LedgerStatementLine[] {
  const layouts = jpStatementLayout(demo.books.form);
  const named = new Set(
    [...layouts.balanceSheet, ...layouts.incomeStatement].flatMap((each) =>
      each.kind === "accounts" ? each.accounts : [],
    ),
  );
  const amounts = new Map<string, number>();
  const sum = (codes: readonly string[] = []) =>
    codes.reduce((total, code) => total + (amounts.get(code) ?? 0), 0);
  return layout.map((each): LedgerStatementLine => {
    const parts =
      each.kind !== "accounts"
        ? []
        : demo.accounts
            .filter((account) =>
              each.accounts.includes(account.code)
                ? true
                : each.rest === account.kind && !named.has(account.code),
            )
            .map((account) => ({
              accountCode: account.code,
              amount:
                (closing.get(account.code) ?? 0) *
                (account.normalSide === each.side ? 1 : -1),
            }))
            .filter((part) => part.amount !== 0);
    const amount =
      each.kind === "heading"
        ? null
        : each.kind === "total"
          ? sum(each.plus) - sum(each.minus)
          : parts.reduce((total, part) => total + part.amount, 0) +
            (each.netIncome === true
              ? each.side === "credit"
                ? netIncome
                : -netIncome
              : 0);
    if (amount !== null) amounts.set(each.code, amount);
    return {
      code: each.code,
      nameJa: each.nameJa,
      nameEn: each.nameEn,
      kind: each.kind === "accounts" ? "line" : each.kind,
      depth: each.depth,
      amount,
      accounts: parts,
    };
  });
}

function statements(
  demo: DemoYearBooks,
  year: LedgerYearRead,
): LedgerStatements {
  const layout = jpStatementLayout(demo.books.form);
  const opening = new Map(
    demo.balances(year.firstMonth).map((row) => [row.accountCode, row.opening]),
  );
  const closing = new Map(
    demo.balances(year.lastMonth).map((row) => [row.accountCode, row.closing]),
  );
  const amountOf = (lines: readonly LedgerStatementLine[], code: string) =>
    lines.find((each) => each.code === code)?.amount ?? 0;
  const incomeStatement = statementLines(
    layout.incomeStatement,
    demo,
    closing,
    0,
  );
  const netIncome = amountOf(incomeStatement, layout.netIncomeLine);
  const balanceSheet = statementLines(
    layout.balanceSheet,
    demo,
    closing,
    netIncome,
  );
  return {
    year: {
      year: year.year,
      firstMonth: year.firstMonth,
      lastMonth: year.lastMonth,
      months: year.months,
      state: year.state,
      closedAt: year.closedAt,
      closedBy: year.closedBy,
      proof: year.proof,
    },
    balanceSheet,
    incomeStatement,
    equity: demo.accounts
      .filter((account) => account.kind === "equity")
      .map((account) => {
        const profit =
          account.code === demo.books.retainedEarningsAccountCode
            ? netIncome
            : 0;
        const start = opening.get(account.code) ?? 0;
        const end = (closing.get(account.code) ?? 0) + profit;
        return {
          accountCode: account.code,
          opening: start,
          change: end - start - profit,
          netIncome: profit,
          closing: end,
        };
      }),
    netIncome,
    totalAssets: amountOf(balanceSheet, layout.totalAssetsLine),
  };
}

/**
 * The Year sheet of a business year of the demo: the months that are not
 * closed and the rows that wait block the close, and each asset has a
 * write-off that the year has not posted.
 */
export function demoYear(demo: DemoYearBooks, year: string): BooksYearView {
  const read = yearRead(demo, year);
  const item = (
    check: BooksYearCheckItem["check"],
    key: string,
    more: Partial<BooksYearCheckItem>,
  ): BooksYearCheckItem => ({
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
  });
  return {
    year: read,
    statements: statements(demo, read),
    checks: [
      ...read.openMonths.map((month) =>
        item("months_open", month, { blocking: true }),
      ),
      ...(read.waitingDrafts === 0
        ? []
        : [
            item("drafts_waiting", read.year, {
              blocking: true,
              amount: read.waitingDrafts,
            }),
          ]),
      ...assetRows(demo, year)
        .filter((row) => (row.writeOff?.limit ?? 0) > 0)
        .map((row) =>
          item("write_off_unposted", row.assetId, {
            limit: row.writeOff?.limit ?? 0,
          }),
        ),
    ],
  };
}

/** The next dates of the tax choices and the returns of the demo company. */
export function demoTaxDates(demo: DemoYearBooks): BooksTaxDatesView {
  const { books, today } = demo;
  const current = ledgerBusinessYear(books, today.slice(0, 7));
  return {
    today,
    dates: booksTaxDates({
      form: books.form,
      exempt: books.taxMethod === "exempt",
      firstMonth: books.firstMonth,
      current,
      previous:
        current.firstMonth > books.firstMonth
          ? ledgerBusinessYear(books, ledgerPreviousMonth(current.firstMonth))
          : null,
      today,
      // The demo compares no consumption tax method.
      methodEffect: null,
    }),
  };
}
