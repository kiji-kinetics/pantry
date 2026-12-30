import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  LEDGER_SMALL_AMOUNT_LIMIT,
  ledgerEntryStatus,
  ledgerNextMonth,
  ledgerPurchaseInvoiceState,
  type LedgerBooksState,
  type LedgerEntry,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";

import { allEntries, type BooksResult } from "./ledger-scope";

type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;
type LedgerSource = LedgerEntry["source"];

const QUALIFIED = "qualified";
const TRANSITIONAL = "transitional";
const NO_CREDIT = "no_credit";
const SUPPLIER_YEARLY_LIMIT =
  "consumption.invoice.transition.supplier_yearly_limit";
const SMALL_AMOUNT_BASE_SALES =
  "consumption.invoice.small_amount.base_period_sales_limit";
const SMALL_AMOUNT_SPECIFIED_SALES =
  "consumption.invoice.small_amount.specified_period_sales_limit";
const EXPORT_SALES = "sales_export";

export async function purchaseLines(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  purchase: Readonly<{
    bookDate: string;
    counterparty: string | null;
    registrationNumber: string | null;
    hasPaper: boolean;
    source: LedgerSource;
    lines: readonly LedgerLineInput[];
  }>,
): Promise<BooksResult<LedgerLineInput[]>> {
  const small =
    purchase.registrationNumber === null &&
    taxablePurchaseTotal(state, purchase.lines) < LEDGER_SMALL_AMOUNT_LIMIT;
  const open = small
    ? await smallAmountOpen(ledger, booksId, state, purchase.bookDate)
    : ({ ok: true, value: true } as const);
  if (!open.ok) return open;
  return withTransitionLimit(ledger, booksId, state, {
    ...purchase,
    lines: withPurchaseInvoiceStates(state, {
      ...purchase,
      smallAmountOpen: open.value,
    }),
  });
}

export async function smallAmountOpen(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  bookDate: string,
): Promise<BooksResult<boolean>> {
  const base = taxRuleOn(JP_TAX_RULES_2026, SMALL_AMOUNT_BASE_SALES, bookDate);
  const specified = taxRuleOn(
    JP_TAX_RULES_2026,
    SMALL_AMOUNT_SPECIFIED_SALES,
    bookDate,
  );
  if (base === undefined || specified === undefined)
    return { ok: true, value: true };
  const year = taxPeriodOf(bookDate, state.books.businessYearStartMonth).from;
  const baseFirst = monthsBefore(year.slice(0, 7), 24);
  if (baseFirst < state.books.firstMonth) return { ok: true, value: true };
  const baseSales = await taxableSales(ledger, booksId, state, baseFirst, 12);
  if (!baseSales.ok) return baseSales;
  if (baseSales.value <= base.value) return { ok: true, value: true };
  const specifiedSales = await taxableSales(
    ledger,
    booksId,
    state,
    monthsBefore(year.slice(0, 7), 12),
    6,
  );
  if (!specifiedSales.ok) return specifiedSales;
  return { ok: true, value: specifiedSales.value <= specified.value };
}

function monthsBefore(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const before = index - count;
  return `${String(Math.floor(before / 12))}-${String((before % 12) + 1).padStart(2, "0")}`;
}

async function taxableSales(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  first: string,
  count: number,
): Promise<BooksResult<number>> {
  let total = 0;
  let month = first;
  for (let each = 0; each < count; each += 1) {
    const listed = await allEntries(ledger, booksId, { month });
    if (!listed.ok) return listed;
    for (const entry of listed.value.entries)
      for (const line of entry.lines) {
        const category = state.taxCategories.find(
          (each) => each.code === line.taxCategory,
        );
        if (
          category === undefined ||
          (category.group !== "sales" && category.group !== "sales_return") ||
          (category.ratePercent === 0 && category.code !== EXPORT_SALES)
        )
          continue;
        const credit = line.side === "credit" ? line.amount : -line.amount;
        total += (credit * 100) / (100 + category.ratePercent);
      }
    month = ledgerNextMonth(month);
  }
  return { ok: true, value: Math.floor(total) };
}

function taxablePurchaseTotal(
  state: Pick<SetUpState, "accounts" | "taxCategories">,
  lines: readonly LedgerLineInput[],
): number {
  return lines
    .filter(
      (line) =>
        line.side === "debit" && taxablePurchase(state, line) === "purchase",
    )
    .reduce((sum, line) => sum + line.amount, 0);
}

export function entryHasPaper(entry: LedgerEntry): boolean {
  return (
    entry.documentIds.length > 0 ||
    entry.lines.some(
      (line) =>
        line.invoiceState === TRANSITIONAL || line.invoiceState === QUALIFIED,
    )
  );
}

function taxablePurchase(
  state: Pick<SetUpState, "accounts" | "taxCategories">,
  line: Pick<LedgerLineInput, "accountCode" | "taxCategory">,
): "purchase" | "purchase_return" | null {
  const code =
    line.taxCategory ??
    state.accounts.find((each) => each.code === line.accountCode)
      ?.defaultTaxCategory;
  const category = state.taxCategories.find((each) => each.code === code);
  if (category === undefined || category.ratePercent <= 0) return null;
  return category.group === "purchase" || category.group === "purchase_return"
    ? category.group
    : null;
}

function withPurchaseInvoiceStates(
  state: Pick<SetUpState, "accounts" | "taxCategories" | "invoiceStates">,
  purchase: Readonly<{
    bookDate: string;
    registrationNumber: string | null;
    hasPaper: boolean;
    smallAmountOpen: boolean;
    lines: readonly LedgerLineInput[];
  }>,
): LedgerLineInput[] {
  const invoiceState = ledgerPurchaseInvoiceState(state.invoiceStates, {
    bookDate: purchase.bookDate,
    total: taxablePurchaseTotal(state, purchase.lines),
    registrationNumber: purchase.registrationNumber,
    hasPaper: purchase.hasPaper,
    smallAmountOpen: purchase.smallAmountOpen,
  });
  return purchase.lines.map((line) =>
    line.invoiceState !== undefined ||
    invoiceState === null ||
    taxablePurchase(state, line) === null
      ? line
      : { ...line, invoiceState },
  );
}

async function withTransitionLimit(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  purchase: Readonly<{
    bookDate: string;
    counterparty: string | null;
    source: LedgerSource;
    lines: readonly LedgerLineInput[];
  }>,
): Promise<BooksResult<LedgerLineInput[]>> {
  const lines = [...purchase.lines];
  if (
    purchase.counterparty === null ||
    !lines.some((line) => line.invoiceState === TRANSITIONAL) ||
    !state.invoiceStates.some((each) => each.code === NO_CREDIT)
  )
    return { ok: true, value: lines };
  const period = taxPeriodOf(
    purchase.bookDate,
    state.books.businessYearStartMonth,
  );
  const limit = transitionYearlyLimit(state, period.from);
  if (limit === null) return { ok: true, value: lines };
  const counted = await transitionalPurchases(ledger, booksId, state, {
    counterparty: purchase.counterparty,
    source: purchase.source,
    ...period,
  });
  if (!counted.ok) return counted;
  return { ok: true, value: splitAtLimit(lines, limit - counted.value) };
}

export function transitionYearlyLimit(
  state: Pick<SetUpState, "books">,
  periodFrom: string,
): number | null {
  const limit = taxRuleOn(JP_TAX_RULES_2026, SUPPLIER_YEARLY_LIMIT, periodFrom);
  return limit === undefined || !limit.forms.includes(state.books.form)
    ? null
    : limit.value;
}

function splitAtLimit(
  lines: readonly LedgerLineInput[],
  room: number,
): LedgerLineInput[] {
  const returned = lines
    .filter(
      (line) => line.invoiceState === TRANSITIONAL && line.side === "credit",
    )
    .reduce((sum, line) => sum + line.amount, 0);
  let left = Math.max(0, room + returned);
  return lines.flatMap((line): LedgerLineInput[] => {
    if (line.invoiceState !== TRANSITIONAL || line.side === "credit")
      return [line];
    if (line.amount <= left) {
      left -= line.amount;
      return [line];
    }
    const kept = left;
    left = 0;
    if (kept === 0) return [{ ...line, invoiceState: NO_CREDIT }];
    const { taxAmount, ...rest } = line;
    const keptTax =
      taxAmount === undefined
        ? undefined
        : Math.floor((taxAmount * kept) / line.amount);
    return [
      {
        ...rest,
        amount: kept,
        ...(keptTax === undefined ? {} : { taxAmount: keptTax }),
      },
      {
        ...rest,
        amount: line.amount - kept,
        invoiceState: NO_CREDIT,
        ...(taxAmount === undefined || keptTax === undefined
          ? {}
          : { taxAmount: taxAmount - keptTax }),
      },
    ];
  });
}

function taxPeriodOf(
  bookDate: string,
  startMonth: number,
): Readonly<{ from: string; until: string }> {
  const year = Number(bookDate.slice(0, 4));
  const month = String(startMonth).padStart(2, "0");
  const first = `${year}-${month}-01`;
  const startYear = first <= bookDate ? year : year - 1;
  return {
    from: `${startYear}-${month}-01`,
    until: `${startYear + 1}-${month}-01`,
  };
}

async function transitionalPurchases(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  query: Readonly<{
    counterparty: string;
    source: LedgerSource;
    from: string;
    until: string;
  }>,
): Promise<BooksResult<number>> {
  const listed = await allEntries(ledger, booksId, {
    counterparty: query.counterparty,
  });
  if (!listed.ok) return listed;
  let total = 0;
  for (const entry of listed.value.entries) {
    if (
      entry.bookDate < query.from ||
      entry.bookDate >= query.until ||
      ledgerEntryStatus(entry) !== "live" ||
      (entry.source.kind === query.source.kind &&
        entry.source.id === query.source.id)
    )
      continue;
    for (const line of entry.lines)
      if (
        line.invoiceState === TRANSITIONAL &&
        taxablePurchase(state, line) !== null
      )
        total += line.side === "debit" ? line.amount : -line.amount;
  }
  return { ok: true, value: total };
}
