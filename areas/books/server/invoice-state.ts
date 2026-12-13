// The invoice state of a purchase (Plan 110, section 1): one rule for a
// supplier's bill, a receipt that Sous Chef read and "No receipt". The dates
// are data of the pack (`creditSteps` of each invoice state in the books
// state), not branches here: a state counts on a date when one of its steps
// lasts to that date.
import type {
  LedgerBooksState,
  LedgerInvoiceState,
  LedgerLineInput,
} from "@kiji-kinetics/ledger-contracts";
import { BOOKS_SMALL_AMOUNT_LIMIT } from "@kiji-kinetics/area-books-contract/ui/books-view";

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
    purchase.hasPaper ? "transitional" : null,
  ];
  for (const code of order) if (code !== null && counts(code)) return code;
  return invoiceStates.some((state) => state.code === "no_credit")
    ? "no_credit"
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
