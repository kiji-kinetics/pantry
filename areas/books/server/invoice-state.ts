// The invoice state of a purchase (Plan 110, section 1): one rule for a
// supplier's bill, a receipt that Sous Chef read and "No receipt". The dates
// are data of the pack (`creditSteps` of each invoice state in the books
// state), not branches here: a state counts on a date when one of its steps
// lasts to that date. The yearly limit of 経過措置 for one seller is a row of
// the rule table (`tax-rules-jp-2026.ts`), read for the tax period of the
// purchase.
import type { LedgerClient } from "@kiji-kinetics/ledger-client";
import {
  ledgerEntryStatus,
  type LedgerBooksState,
  type LedgerInvoiceState,
  type LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { taxRuleOn } from "@kiji-kinetics/area-books-contract/ui/tax-rules";
import { JP_TAX_RULES_2026 } from "@kiji-kinetics/area-books-contract/ui/tax-rules-jp-2026";

import { failure, type BooksResult } from "./ledger-scope";

type SetUpState = Extract<LedgerBooksState, { state: "set_up" }>;

const TRANSITIONAL = "transitional";
const NO_CREDIT = "no_credit";
/** The row of the yearly limit of 経過措置 for one seller, with tax. */
const SUPPLIER_YEARLY_LIMIT =
  "consumption.invoice.transition.supplier_yearly_limit";

/**
 * The invoice state of a purchase on its date, or null when the pack has
 * none that fits:
 *
 * - 適格 (`qualified`) with the supplier's T-number;
 * - else 少額特例 (`small_amount`) under ¥10,000 with tax for the whole
 *   purchase, while the pack's date of the rule lasts;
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
  }>,
): string | null {
  const counts = (code: string) =>
    invoiceStates.some(
      (state) =>
        state.code === code &&
        state.creditSteps.some((step) => step.until >= purchase.bookDate),
    );
  const order = [
    purchase.registrationNumber === null ? null : "qualified",
    purchase.total < BOOKS_SMALL_AMOUNT_LIMIT ? "small_amount" : null,
    purchase.hasPaper ? TRANSITIONAL : null,
  ];
  for (const code of order) if (code !== null && counts(code)) return code;
  return invoiceStates.some((state) => state.code === NO_CREDIT)
    ? NO_CREDIT
    : null;
}

/**
 * The lines of a purchase with the invoice state of each purchase line on
 * its date, by `purchaseInvoiceState` for the total of the debit lines: a
 * supplier's bill (with its paper), "No receipt" and the row of a bank or
 * card line with no document (with none). A line that already names a
 * state keeps it.
 */
export function withPurchaseInvoiceStates(
  state: Pick<
    Extract<LedgerBooksState, { state: "set_up" }>,
    "accounts" | "taxCategories" | "invoiceStates"
  >,
  purchase: Readonly<{
    bookDate: string;
    registrationNumber: string | null;
    hasPaper: boolean;
    lines: readonly LedgerLineInput[];
  }>,
): LedgerLineInput[] {
  const total = purchase.lines
    .filter((line) => line.side === "debit")
    .reduce((sum, line) => sum + line.amount, 0);
  const invoiceState = purchaseInvoiceState(state.invoiceStates, {
    bookDate: purchase.bookDate,
    total,
    registrationNumber: purchase.registrationNumber,
    hasPaper: purchase.hasPaper,
  });
  return purchase.lines.map((line) => {
    if (line.invoiceState !== undefined || invoiceState === null) return line;
    const account = state.accounts.find(
      (each) => each.code === line.accountCode,
    );
    const code = line.taxCategory ?? account?.defaultTaxCategory;
    const category = state.taxCategories.find((each) => each.code === code);
    return category?.group === "purchase" ? { ...line, invoiceState } : line;
  });
}

/**
 * The lines of a purchase under the yearly limit of 経過措置: in a tax period
 * that the limit covers, the purchases with 経過措置 from one seller with no
 * T-number count up to the limit, with tax. The part of the purchase over
 * it gets 控除不可, so a line that crosses the limit becomes two lines. The
 * seller is the counterparty of the entries, and the tax period is the
 * business year of the books. A purchase with no line of 経過措置 reads
 * nothing.
 */
export async function withTransitionLimit(
  ledger: LedgerClient,
  booksId: string,
  state: SetUpState,
  purchase: Readonly<{
    bookDate: string;
    counterparty: string | null;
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
  const limit = taxRuleOn(
    JP_TAX_RULES_2026,
    SUPPLIER_YEARLY_LIMIT,
    period.from,
  );
  if (limit === undefined || !limit.forms.includes(state.books.form))
    return { ok: true, value: lines };
  const counted = await transitionalPurchases(ledger, booksId, {
    counterparty: purchase.counterparty,
    ...period,
  });
  if (!counted.ok) return counted;
  return {
    ok: true,
    value: splitAtLimit(lines, Math.max(0, limit.value - counted.value)),
  };
}

/**
 * The lines with the room that 経過措置 has left: each line of 経過措置 takes
 * from the room in order; the part of a line over it is a line of 控除不可.
 */
function splitAtLimit(
  lines: readonly LedgerLineInput[],
  room: number,
): LedgerLineInput[] {
  let left = room;
  return lines.flatMap((line): LedgerLineInput[] => {
    if (line.invoiceState !== TRANSITIONAL || line.amount <= left) {
      if (line.invoiceState === TRANSITIONAL) left -= line.amount;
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
 * The yen of the lines of 経過措置 of the live entries of one counterparty in
 * a tax period.
 */
async function transitionalPurchases(
  ledger: LedgerClient,
  booksId: string,
  query: Readonly<{ counterparty: string; from: string; until: string }>,
): Promise<BooksResult<number>> {
  let total = 0;
  let cursor: string | undefined;
  do {
    const page = await ledger.listEntries(booksId, {
      counterparty: query.counterparty,
      ...(cursor === undefined ? {} : { cursor }),
    });
    if (!page.ok) return { ok: false, error: failure(page) };
    for (const entry of page.value.entries) {
      if (
        entry.bookDate < query.from ||
        entry.bookDate >= query.until ||
        ledgerEntryStatus(entry) !== "live"
      )
        continue;
      for (const line of entry.lines)
        if (line.invoiceState === TRANSITIONAL)
          total += line.side === "debit" ? line.amount : -line.amount;
    }
    cursor = page.value.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return { ok: true, value: total };
}
