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
