// The invoice state of a purchase (Plan 110, section 1): one rule for each
// path that posts a purchase (`purchaseLines`). The dates
// are data of the pack (`creditSteps` of each invoice state in the books
// state), not branches here: a state counts on a date when one of its steps
// lasts to that date. The yearly limit of 経過措置 for one seller is a row of
// the rule table (`tax-rules-jp-2026.ts`), read for the tax period of the
// purchase.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  ledgerNextMonth,
  type LedgerBooksState,
  type LedgerEntry,
  type LedgerInvoiceState,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";

import { allEntries, type BooksResult } from "./ledger-scope";

type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;
type LedgerSource = LedgerEntry["source"];

const QUALIFIED = "qualified";
const TRANSITIONAL = "transitional";
const NO_CREDIT = "no_credit";
/** The row of the yearly limit of 経過措置 for one seller, with tax. */
const SUPPLIER_YEARLY_LIMIT =
  "consumption.invoice.transition.supplier_yearly_limit";
/** The rows of the shops that 少額特例 is open to, by their sales. */
const SMALL_AMOUNT_BASE_SALES =
  "consumption.invoice.small_amount.base_period_sales_limit";
const SMALL_AMOUNT_SPECIFIED_SALES =
  "consumption.invoice.small_amount.specified_period_sales_limit";
/** The zero-rated sales that count as taxable sales. */
const EXPORT_SALES = "sales_export";

/**
 * The invoice state of a purchase on its date, or null when the pack has
 * none that fits:
 *
 * - 適格 (`qualified`) with the supplier's T-number;
 * - else 少額特例 (`small_amount`) under ¥10,000 with tax for the whole
 *   purchase, while the pack's date of the rule lasts, unless the books show
 *   that the rule is closed to the shop (`smallAmountOpen` false);
 * - else 経過措置 (`transitional`) by the date, when the purchase has a
 *   paper that names the seller (a bill or a receipt, not "No receipt");
 * - else 控除不可 (`no_credit`).
 */
export function purchaseInvoiceState(
  invoiceStates: readonly LedgerInvoiceState[],
  purchase: Readonly<{
    bookDate: string;
    /** The total of the purchase with tax, in yen. */
    total: number;
    registrationNumber: string | null;
    /** False for an expense with no receipt: 経過措置 needs a paper. */
    hasPaper: boolean;
    /** False when the books show that 少額特例 is closed to the shop. */
    smallAmountOpen?: boolean;
  }>,
): string | null {
  const counts = (code: string) =>
    invoiceStates.some(
      (state) =>
        state.code === code &&
        state.creditSteps.some((step) => step.until >= purchase.bookDate),
    );
  const order = [
    purchase.registrationNumber === null ? null : QUALIFIED,
    purchase.total < BOOKS_SMALL_AMOUNT_LIMIT &&
    purchase.smallAmountOpen !== false
      ? "small_amount"
      : null,
    purchase.hasPaper ? TRANSITIONAL : null,
  ];
  for (const code of order) if (code !== null && counts(code)) return code;
  return invoiceStates.some((state) => state.code === NO_CREDIT)
    ? NO_CREDIT
    : null;
}

/**
 * The lines of a purchase with the invoice state of each taxable purchase
 * line on its date (`purchaseInvoiceState` for the total of its taxable
 * purchase debits), up to the yearly limit of 経過措置 for the seller. Each
 * path that posts a purchase calls it: a supplier's bill (with its paper), a
 * receipt that Sous Chef read or a person confirmed, "No receipt", the row of
 * a bank or card line, and a correction. A line that already names a state
 * keeps it. `source` is the purchase's own source: an entry of it is not
 * counted against the limit, so a repeat or a correction gives the same
 * lines.
 */
export async function purchaseLines(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  purchase: Readonly<{
    bookDate: string;
    counterparty: string | null;
    registrationNumber: string | null;
    /** False for an expense with no receipt: 経過措置 needs a paper. */
    hasPaper: boolean;
    source: LedgerSource;
    lines: readonly LedgerLineInput[];
  }>,
): Promise<BooksResult<LedgerLineInput[]>> {
  // The sales of earlier years are read only for a purchase that 少額特例
  // would take.
  const small =
    purchase.registrationNumber === null &&
    taxablePurchaseTotal(state, purchase.lines) < BOOKS_SMALL_AMOUNT_LIMIT;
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

/**
 * Whether 少額特例 is open to the shop on a date. The law opens it to a shop
 * whose taxable sales (with no tax) were ¥100M or less in the base period
 * (the business year two years before) or ¥50M or less in the specified
 * period (the first six months of the year before), by the rows of the rule
 * table. By the owner's tax rule, Books closes it only when its own books
 * prove both: each month of both periods is in the books, and both sums are
 * over their limits. Else, as for books that start later, it stays open.
 */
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
  // A period that starts before the books cannot be proved.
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

/** The month `count` months before a month. */
function monthsBefore(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const before = index - count;
  return `${String(Math.floor(before / 12))}-${String((before % 12) + 1).padStart(2, "0")}`;
}

/**
 * The taxable sales with no tax of `count` months from `first`: the sales
 * at a rate less their returns, with the tax taken out, and the zero-rated
 * export sales. Each entry posted in the months counts, also a reversal.
 */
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

/** The total of the taxable purchase debits, the base of 少額特例. */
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

/**
 * Whether an entry has a paper that names its seller: a document in the
 * books, or a line whose state needs one (適格 or 経過措置), such as a bill
 * whose paper is the original.
 */
export function entryHasPaper(entry: LedgerEntry): boolean {
  return (
    entry.documentIds.length > 0 ||
    entry.lines.some(
      (line) =>
        line.invoiceState === TRANSITIONAL || line.invoiceState === QUALIFIED,
    )
  );
}

/**
 * The tax category of a line that gets an invoice state: a taxable purchase
 * or its return. A non-taxable purchase (0%) has no input tax, so it gets no
 * state and does not count against the limit.
 */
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
  const invoiceState = purchaseInvoiceState(state.invoiceStates, {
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

/**
 * The lines of a purchase under the yearly limit of 経過措置: in a tax period
 * that the limit covers, the purchases with 経過措置 from one seller with no
 * T-number count up to the limit, with tax. The part of the purchase over
 * it gets 控除不可, so a line that crosses the limit becomes two lines. A
 * return (a credit line of 経過措置) gives its yen back first. The seller is
 * the counterparty of the entries, and the tax period is the business year
 * of the books. A purchase with no line of 経過措置 reads nothing.
 */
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

/**
 * The yearly limit of 経過措置 for one seller, with tax, in the tax period
 * that starts on `periodFrom` (the row of the rule table), or null when no
 * row covers the period or the form of the books.
 */
export function transitionYearlyLimit(
  state: Pick<SetUpState, "books">,
  periodFrom: string,
): number | null {
  const limit = taxRuleOn(JP_TAX_RULES_2026, SUPPLIER_YEARLY_LIMIT, periodFrom);
  return limit === undefined || !limit.forms.includes(state.books.form)
    ? null
    : limit.value;
}

/**
 * The lines with the room that 経過措置 has left: a return adds its yen to
 * the room, then each debit line of 経過措置 takes from the room in order;
 * the part of a line over it is a line of 控除不可.
 */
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

/** The first day of the tax period of a date, and the first day after it. */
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

/**
 * The yen of the taxable lines of 経過措置 of the live entries of one
 * counterparty in a tax period, debits less returns, other than the entries
 * of the purchase's own source.
 */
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
