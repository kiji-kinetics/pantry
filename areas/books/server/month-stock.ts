// The stock of a month end in the books (Plan 110 phase 3, "Stock"). Kitchen
// knows the stock: the Worker wires its read to the port `booksStockValue`,
// so Books imports no Kitchen file. Books keeps the list as a document of
// the books (kind `stock_list`, a CSV file) and posts the stock:
//
// - in the first month of the business year, and in the first month of the
//   books (which can start in the middle of a year), the opening stock goes
//   to the cost of sales (期首棚卸高 / 原材料, 製品), once a year;
// - in each other month, the stock of the month before comes out
//   (期末棚卸高 / 原材料, 製品);
// - each month, the new closing stock goes in (原材料, 製品 / 期末棚卸高).
//
// Supplies (packaging, operating supplies) are 貯蔵品, and their other side
// is 消耗品費. The amount that comes out is the balance of each stock account
// at the start of the month, with the opening entry of the books in their
// first month: the closing stock of the month before when it was posted. The
// source of each entry is the month and its step, and a step that has its
// live entry posts nothing again. A step whose entry a person reversed posts
// again as the replacement of that entry, and only live entries count: a
// reversed later month blocks no earlier month. A later read of the month
// reads the kept list and calculates nothing again.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  ledgerLastDay,
  ledgerLocalDate,
  ledgerMonthStart,
  ledgerNextMonth,
  type LedgerActor,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import type { BooksMonthStockView } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { csvText } from "@kiji-kinetics/std/csv";

import {
  boundLedger,
  failure,
  type BooksFailure,
  type BooksResult,
  type BooksScope,
} from "./ledger-scope";
import { PACK_LABELS, packLanguage, type BooksCostBasis } from "./pack-labels";
import { setUpState, type SetUpState } from "./receipts";

/** The account group of an item: 原材料, 製品, or 貯蔵品 for supplies. */
type BooksStockKind = "ingredient" | "finished" | "supplies";

/** One item of the stock at a month end, as Kitchen knows it. */
type BooksStockRow = Readonly<{
  itemId: string;
  itemName: string;
  kind: BooksStockKind;
  /** The quantity at the month end, in the base unit of the item. */
  quantity: number;
  /** The base unit code of the item ("gram", "milliliter", "each"). */
  unit: string;
  /** The cost of one base unit in minor units, or null when unknown. */
  unitCostMinor: number | null;
  /** The value in whole minor units; 0 for an item with no cost. */
  valueMinor: number;
  costBasis: BooksCostBasis | null;
  /** The last stock count before the month end, ISO 8601 in UTC, or null. */
  lastCountedAt: string | null;
}>;

export type BooksStockValuePort = (
  input: Readonly<{
    env: Env;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    /** The month end: midnight of the next month on the books' clock. */
    at: string;
  }>,
) => Promise<Result<readonly BooksStockRow[], "commerce_unavailable">>;

export const booksStockValue =
  definePort<BooksStockValuePort>("books_stock_value");

/** The source kind of the stock entries; the id is `<month>/<step>`. */
export const STOCK_SOURCE = "pantry.stock";

type StockStep = "opening" | "take_out" | "closing";

/** The asset account of each kind, and its other side in the cost of sales. */
const ACCOUNTS: Readonly<
  Record<
    BooksStockKind,
    Readonly<{ asset: string; opening: string; closing: string }>
  >
> = {
  ingredient: {
    asset: "raw_materials",
    opening: "opening_inventory",
    closing: "closing_inventory",
  },
  finished: {
    asset: "finished_goods",
    opening: "opening_inventory",
    closing: "closing_inventory",
  },
  supplies: {
    asset: "stored_supplies",
    opening: "supplies",
    closing: "supplies",
  },
};

const KINDS = Object.keys(ACCOUNTS) as readonly BooksStockKind[];

const MEMOS: Readonly<Record<StockStep, string>> = {
  opening: "期首棚卸高",
  take_out: "前月末の棚卸高の戻し",
  closing: "期末棚卸高",
};

const NOT_ENDED: BooksFailure = { code: "stock_month_not_ended", status: 409 };
const LATER_POSTED: BooksFailure = {
  code: "stock_later_month_posted",
  status: 409,
};
const BEFORE_BOOKS: BooksFailure = { code: "period_before_books", status: 409 };
const ACCOUNT_MISSING: BooksFailure = {
  code: "books_account_missing",
  status: 409,
};
const STOCK_UNAVAILABLE: BooksFailure = {
  code: "books_stock_unavailable",
  status: 503,
};

/**
 * Posts the stock of a month that has ended: the kept list and its entries.
 * A second run writes nothing and answers the same entries.
 */
export async function postMonthStock(
  scope: BooksScope,
  input: Readonly<{ month: string; env: Env; actor: LedgerActor; now: number }>,
): Promise<BooksResult<BooksMonthStockView>> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const state = await setUpState(ledger, booksId);
  if (!state.ok) return state;
  const { books, timeZone } = state.value;
  const { month } = input;
  const today = ledgerLocalDate(new Date(input.now).toISOString(), timeZone);
  if (month >= today.slice(0, 7)) return { ok: false, error: NOT_ENDED };
  if (month < books.firstMonth) return { ok: false, error: BEFORE_BOOKS };
  const needed = KINDS.flatMap((kind) => Object.values(ACCOUNTS[kind]));
  if (needed.some((code) => !state.value.accounts.some((a) => a.code === code)))
    return { ok: false, error: ACCOUNT_MISSING };
  const listed = await stockEntries(ledger, booksId);
  if (!listed.ok) return listed;
  // A later month's live stock took out this month's balance already.
  if (
    listed.value.some(
      (entry) =>
        ledgerEntryStatus(entry) === "live" && stockMonth(entry) > month,
    )
  )
    return { ok: false, error: LATER_POSTED };
  const posted = liveSteps(listed.value, month);
  const step = (name: StockStep) => posted.get(`${month}/${name}`);
  // The entry of a step that a person reversed: a new post replaces it.
  const reversed = (name: StockStep) =>
    listed.value.find(
      (entry) =>
        entry.source.id === `${month}/${name}` &&
        ledgerEntryStatus(entry) === "reversed",
    );
  const opening =
    month === books.firstMonth ||
    Number(month.slice(5)) === books.businessYearStartMonth;

  // The kept list, or a new one from Kitchen. Its closing entry posts
  // first, so a month with entries and no closing entry has no stock. A
  // reversed closing entry reads the stock again.
  const keptId =
    reversed("closing") === undefined
      ? [...posted.values()].find((entry) => entry.documentIds.length > 0)
          ?.documentIds[0]
      : step("closing")?.documentIds[0];
  const kept =
    keptId === undefined
      ? await keepStockList(scope, ledger, booksId, state.value, input)
      : ({
          ok: true,
          value: { documentId: keptId, totals: closingTotals(step("closing")) },
        } as const);
  if (!kept.ok) return kept;
  const { documentId, totals: closing } = kept.value;
  const entries: LedgerEntry[] = [];
  const post = async (
    name: StockStep,
    bookDate: string,
    lines: readonly LedgerLineInput[],
  ): Promise<BooksResult<true>> => {
    const before = step(name);
    if (before !== undefined) {
      entries.push(before);
      return { ok: true, value: true };
    }
    if (lines.length === 0) return { ok: true, value: true };
    const replaces = reversed(name)?.entryId;
    const entry = await ledger.post(booksId, {
      bookDate,
      source: { kind: STOCK_SOURCE, id: `${month}/${name}` },
      ...(replaces === undefined ? {} : { replacesEntryId: replaces }),
      memo: `${MEMOS[name]} ${month}`,
      actor: input.actor,
      lines: [...lines],
      documentIds: [documentId],
    });
    if (!entry.ok) return { ok: false, error: failure(entry) };
    entries.push(entry.value);
    return { ok: true, value: true };
  };
  const closed = await post(
    "closing",
    ledgerLastDay(month),
    stockLines(closing, "closing", "in"),
  );
  if (!closed.ok) return closed;
  const start = await startBalances(ledger, booksId, state.value, month);
  if (!start.ok) return start;
  const outStep = opening ? "opening" : "take_out";
  const out = await post(
    outStep,
    `${month}-01`,
    stockLines(start.value, outStep, "out"),
  );
  if (!out.ok) return out;
  // A list with no entry changes no balance, but the Documents sheet shows
  // it: tell the open pages. Each posted entry told them already.
  if (entries.length === 0) await scope.changed?.(month);
  return {
    ok: true,
    value: {
      month,
      documentId,
      closingValue: KINDS.reduce((sum, kind) => sum + closing[kind], 0),
      entries: entries.toSorted((left, right) =>
        left.bookDate.localeCompare(right.bookDate),
      ),
    },
  };
}

/**
 * The stock of a month as the books keep it: its entries and the text of
 * the kept list, or null when the month has no stock entry.
 */
export async function readMonthStock(
  scope: BooksScope,
  month: string,
): Promise<
  BooksResult<
    Readonly<{
      month: string;
      entries: readonly LedgerEntry[];
      closingValue: number;
      stockList: string | null;
    }>
  >
> {
  const bound = await boundLedger(scope);
  if (!bound.ok) return bound;
  const { ledger, booksId } = bound.value;
  const kept = await keptStockList(ledger, booksId, month);
  if (!kept.ok) return kept;
  if (kept.value === null)
    return {
      ok: true,
      value: { month, entries: [], closingValue: 0, stockList: null },
    };
  const file = await ledger.readDocumentFile(booksId, kept.value.documentId);
  if (!file.ok) return { ok: false, error: failure(file) };
  const closing = closingTotals(
    kept.value.entries.find((entry) => entry.source.id === `${month}/closing`),
  );
  return {
    ok: true,
    value: {
      month,
      entries: kept.value.entries,
      closingValue: KINDS.reduce((sum, kind) => sum + closing[kind], 0),
      stockList: (await file.value.text()).replace(/^﻿/u, ""),
    },
  };
}

/** The month of a stock entry: its source names it, also for a reversal. */
function stockMonth(entry: LedgerEntry): string {
  return entry.source.id.slice(0, 7);
}

/**
 * The live stock entries of a month by their source, one for each step. A
 * reversal keeps the source of its entry and can be in a later month; a
 * correction or a new post replaces the reversed entry.
 */
function liveSteps(
  entries: readonly LedgerEntry[],
  month: string,
): ReadonlyMap<string, LedgerEntry> {
  return new Map(
    entries
      .filter(
        (entry) =>
          stockMonth(entry) === month && ledgerEntryStatus(entry) === "live",
      )
      .map((entry) => [entry.source.id, entry]),
  );
}

/** The stock entries of a month and the id of the list that they keep. */
export async function keptStockList(
  ledger: LedgerClient,
  booksId: string,
  month: string,
): Promise<
  BooksResult<Readonly<{
    documentId: string;
    entries: readonly LedgerEntry[];
  }> | null>
> {
  const listed = await ledger.listEntries(booksId, {
    month,
    sourceKind: STOCK_SOURCE,
  });
  if (!listed.ok) return { ok: false, error: failure(listed) };
  const entries = [...liveSteps(listed.value.entries, month).values()];
  const documentId = entries.find((entry) => entry.documentIds.length > 0)
    ?.documentIds[0];
  return {
    ok: true,
    value: documentId === undefined ? null : { documentId, entries },
  };
}

/** Each stock entry of the books, page after page: at most three a month. */
async function stockEntries(
  ledger: LedgerClient,
  booksId: string,
): Promise<BooksResult<LedgerEntry[]>> {
  const entries: LedgerEntry[] = [];
  let cursor: string | null = null;
  do {
    const listed = await ledger.listEntries(booksId, {
      sourceKind: STOCK_SOURCE,
      ...(cursor === null ? {} : { cursor }),
    });
    if (!listed.ok) return { ok: false, error: failure(listed) };
    entries.push(...listed.value.entries);
    cursor = listed.value.nextCursor;
  } while (cursor !== null);
  return { ok: true, value: entries };
}

type Totals = Readonly<Record<BooksStockKind, number>>;

const NO_STOCK: Totals = { ingredient: 0, finished: 0, supplies: 0 };

/** The stock of each kind in a closing entry: its debit on each asset. */
function closingTotals(entry: LedgerEntry | undefined): Totals {
  if (entry === undefined) return NO_STOCK;
  const sum = (kind: BooksStockKind) =>
    entry.lines
      .filter(
        (line) =>
          line.accountCode === ACCOUNTS[kind].asset && line.side === "debit",
      )
      .reduce((total, line) => total + line.amount, 0);
  return {
    ingredient: sum("ingredient"),
    finished: sum("finished"),
    supplies: sum("supplies"),
  };
}

/**
 * The lines of a stock step: `in` debits each asset, `out` credits it. A
 * balance below zero swaps the sides; a zero gives no line.
 */
function stockLines(
  totals: Totals,
  step: StockStep,
  direction: "in" | "out",
): LedgerLineInput[] {
  const debits = new Map<string, number>();
  const add = (accountCode: string, debit: number) =>
    debits.set(accountCode, (debits.get(accountCode) ?? 0) + debit);
  const sign = direction === "in" ? 1 : -1;
  for (const kind of KINDS) {
    const accounts = ACCOUNTS[kind];
    add(accounts.asset, sign * totals[kind]);
    add(
      step === "opening" ? accounts.opening : accounts.closing,
      -sign * totals[kind],
    );
  }
  const lines: LedgerLineInput[] = [...debits]
    .filter(([, debit]) => debit !== 0)
    .map(([accountCode, debit]) => ({
      accountCode,
      side: debit > 0 ? "debit" : "credit",
      amount: Math.abs(debit),
      // A stock move is outside the consumption tax, also on 消耗品費.
      taxCategory: "outside_scope",
    }));
  // The debits first, as a person writes an entry.
  return lines.toSorted(
    (left, right) =>
      Number(left.side === "credit") - Number(right.side === "credit"),
  );
}

/**
 * The balance of each stock account at the start of a month, on its debit
 * side. In the first month of the books, the opening entry of the setup is
 * in the month, so its stock counts too.
 */
async function startBalances(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  month: string,
): Promise<BooksResult<Totals>> {
  const balance = await ledger.trialBalance(booksId, month);
  if (!balance.ok) return { ok: false, error: failure(balance) };
  const setup =
    month === state.books.firstMonth && state.books.openingEntryId !== null
      ? await ledger.readEntry(booksId, state.books.openingEntryId)
      : null;
  if (setup !== null && !setup.ok) return { ok: false, error: failure(setup) };
  const of = (kind: BooksStockKind) => {
    const code = ACCOUNTS[kind].asset;
    const before =
      balance.value.rows.find((row) => row.accountCode === code)?.opening ?? 0;
    const opened = (setup?.value.lines ?? [])
      .filter((line) => line.accountCode === code)
      .reduce(
        (sum, line) => sum + (line.side === "debit" ? 1 : -1) * line.amount,
        0,
      );
    return before + opened;
  };
  return {
    ok: true,
    value: {
      ingredient: of("ingredient"),
      finished: of("finished"),
      supplies: of("supplies"),
    },
  };
}

/**
 * Reads the stock at the month end from Kitchen and keeps it as a document
 * of the books: a CSV file in the language of the pack.
 */
async function keepStockList(
  scope: BooksScope,
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  input: Readonly<{ month: string; env: Env; actor: LedgerActor }>,
): Promise<BooksResult<Readonly<{ documentId: string; totals: Totals }>>> {
  const rows = await booksStockValue.use()({
    env: input.env,
    db: scope.db,
    organisationId: scope.organisationId,
    at: ledgerMonthStart(ledgerNextMonth(input.month), state.timeZone),
  });
  if (!rows.ok) return { ok: false, error: STOCK_UNAVAILABLE };
  const added = await ledger.addDocument(booksId, {
    kind: "stock_list",
    fileName: `stock-${input.month}.csv`,
    contentType: "text/csv",
    actor: input.actor,
    bytes: new TextEncoder().encode(stockCsv(state, rows.value)),
  });
  if (!added.ok) return { ok: false, error: failure(added) };
  const total = (kind: BooksStockKind) =>
    rows.value
      .filter((row) => row.kind === kind)
      .reduce((sum, row) => sum + row.valueMinor, 0);
  return {
    ok: true,
    value: {
      documentId: added.value.documentId,
      totals: {
        ingredient: total("ingredient"),
        finished: total("finished"),
        supplies: total("supplies"),
      },
    },
  };
}

const STOCK_HEADERS = {
  ja: [
    "区分",
    "品目",
    "数量",
    "単位",
    "単価",
    "金額",
    "単価の根拠",
    "最終棚卸日",
  ],
  en: [
    "Kind",
    "Item",
    "Quantity",
    "Unit",
    "Unit cost",
    "Value",
    "Cost basis",
    "Last count",
  ],
} as const;

const TOTAL = { ja: "合計", en: "Total" } as const;

/**
 * `stock-value.csv`: each item with its quantity, unit cost and value, and
 * the total. The kind is the name of its account in the chart.
 */
function stockCsv(state: SetUpState, rows: readonly BooksStockRow[]): string {
  const language = packLanguage(state.books.pack);
  const labels = PACK_LABELS[language];
  const accountName = (kind: BooksStockKind) => {
    const account = state.accounts.find(
      (each) => each.code === ACCOUNTS[kind].asset,
    );
    return account === undefined
      ? kind
      : language === "ja"
        ? account.nameJa
        : account.nameEn;
  };
  return csvText(STOCK_HEADERS[language], [
    ...rows.map((row) => [
      accountName(row.kind),
      row.itemName,
      row.quantity,
      labels.unit[row.unit] ?? row.unit,
      row.unitCostMinor,
      row.valueMinor,
      row.costBasis === null ? "" : labels.basis[row.costBasis],
      row.lastCountedAt === null
        ? ""
        : ledgerLocalDate(row.lastCountedAt, state.timeZone),
    ]),
    [
      TOTAL[language],
      "",
      null,
      "",
      null,
      rows.reduce((sum, row) => sum + row.valueMinor, 0),
      "",
      "",
    ],
  ]);
}
