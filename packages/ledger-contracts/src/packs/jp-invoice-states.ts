// The invoice states of a purchase line in Japan (Plan 110) and the dates of
// their credit. They are part of the contract: the `jp` pack of the engine
// credits a purchase with them, and an app reads the same steps for the rows
// of its rule table, with the source of each date (Plan 113).
import type { LedgerInvoiceState } from "../records.ts";

/**
 * The steps of 経過措置 are the ones of the tax reform of 令和8年度 (2026),
 * and 少額特例 ends on 30 September 2029. Both were read at the National Tax
 * Agency on 13 December 2026 (インボイスQ&A 問113 of April 2026; タックス
 * アンサー No.6496).
 */
export const JP_INVOICE_STATES: readonly LedgerInvoiceState[] = [
  {
    code: "qualified",
    nameJa: "適格",
    nameEn: "Qualified invoice",
    creditSteps: [{ until: "9999-12-31", creditPercent: 100 }],
  },
  {
    code: "small_amount",
    nameJa: "少額特例",
    nameEn: "Small-amount exception",
    creditSteps: [{ until: "2029-09-30", creditPercent: 100 }],
  },
  {
    code: "transitional",
    nameJa: "経過措置",
    nameEn: "Transitional measure",
    creditSteps: [
      { until: "2026-09-30", creditPercent: 80 },
      { until: "2028-09-30", creditPercent: 70 },
      { until: "2030-09-30", creditPercent: 50 },
      { until: "2031-09-30", creditPercent: 30 },
    ],
  },
  {
    code: "no_credit",
    nameJa: "控除不可",
    nameEn: "No credit",
    creditSteps: [],
  },
];

/** 少額特例: a purchase under this total with tax, in yen (消費税法 平成28年改正法附則 53の2). */
export const LEDGER_SMALL_AMOUNT_LIMIT = 10_000;

/**
 * The invoice state of a purchase on its date, or null when the pack has
 * none that fits. Books gives it to each purchase, and the engine to the
 * entry of a fixed entry whose state ended before the entry's date:
 *
 * - 適格 (`qualified`) with the supplier's T-number;
 * - else 少額特例 (`small_amount`) under ¥10,000 with tax for the whole
 *   purchase, while the pack's date of the rule lasts, unless the app shows
 *   that the rule is closed to the shop (`smallAmountOpen` false);
 * - else 経過措置 (`transitional`) by the date, when the purchase has a
 *   paper that names the seller (a bill or a receipt, not "No receipt");
 * - else 控除不可 (`no_credit`).
 */
export function ledgerPurchaseInvoiceState(
  invoiceStates: readonly LedgerInvoiceState[],
  purchase: Readonly<{
    bookDate: string;
    /** The total of the purchase with tax, in yen. */
    total: number;
    registrationNumber: string | null;
    /** False for an expense with no receipt: 経過措置 needs a paper. */
    hasPaper: boolean;
    /** False when the app shows that 少額特例 is closed to the shop. */
    smallAmountOpen?: boolean;
  }>,
): string | null {
  const order = [
    purchase.registrationNumber === null ? null : "qualified",
    purchase.total < LEDGER_SMALL_AMOUNT_LIMIT &&
    purchase.smallAmountOpen !== false
      ? "small_amount"
      : null,
    purchase.hasPaper ? "transitional" : null,
  ];
  for (const code of order)
    if (
      code !== null &&
      ledgerInvoiceStateCounts(invoiceStates, code, purchase.bookDate)
    )
      return code;
  return invoiceStates.some((state) => state.code === "no_credit")
    ? "no_credit"
    : null;
}

/** Whether an invoice state has a step of credit that lasts to a date. */
export function ledgerInvoiceStateCounts(
  invoiceStates: readonly LedgerInvoiceState[],
  code: string,
  date: string,
): boolean {
  return invoiceStates.some(
    (state) =>
      state.code === code &&
      state.creditSteps.some((step) => step.until >= date),
  );
}
