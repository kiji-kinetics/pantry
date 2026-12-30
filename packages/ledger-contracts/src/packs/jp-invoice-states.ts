import type { LedgerInvoiceState } from "../records.ts";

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

export const LEDGER_SMALL_AMOUNT_LIMIT = 10_000;

export function ledgerPurchaseInvoiceState(
  invoiceStates: readonly LedgerInvoiceState[],
  purchase: Readonly<{
    bookDate: string;
    total: number;
    registrationNumber: string | null;
    hasPaper: boolean;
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
