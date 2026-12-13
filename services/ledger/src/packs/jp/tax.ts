// The tax categories and the invoice states of Japan (Plan 110). Pantry
// prepares the books; the accountant keeps the tax decisions.
import type { LedgerTaxCategory } from "@kiji-kinetics/ledger-contracts";

// The invoice states are part of the contract (`jp-invoice-states.ts`): the
// engine credits a purchase with them, and an app gives each date its source.
export { JP_INVOICE_STATES } from "@kiji-kinetics/ledger-contracts";

/** The version of the Japan pack; raise it with each new code. */
export const JP_PACK_VERSION = 1;

export const JP_TAX_CATEGORIES: readonly LedgerTaxCategory[] = [
  {
    code: "sales_10",
    nameJa: "課税売上 10%",
    nameEn: "Taxable sales 10%",
    group: "sales",
    ratePercent: 10,
  },
  {
    code: "sales_8_reduced",
    nameJa: "課税売上 8% (軽減)",
    nameEn: "Taxable sales 8% (reduced)",
    group: "sales",
    ratePercent: 8,
  },
  {
    code: "sales_export",
    nameJa: "輸出免税",
    nameEn: "Export sales (zero-rated)",
    group: "sales",
    ratePercent: 0,
  },
  {
    code: "sales_non_taxable",
    nameJa: "非課税売上",
    nameEn: "Non-taxable sales",
    group: "sales",
    ratePercent: 0,
  },
  {
    code: "sales_return_10",
    nameJa: "課税売上返還 10%",
    nameEn: "Sales returns 10%",
    group: "sales_return",
    ratePercent: 10,
  },
  {
    code: "sales_return_8_reduced",
    nameJa: "課税売上返還 8% (軽減)",
    nameEn: "Sales returns 8% (reduced)",
    group: "sales_return",
    ratePercent: 8,
  },
  {
    code: "purchase_10",
    nameJa: "課税仕入 10%",
    nameEn: "Taxable purchases 10%",
    group: "purchase",
    ratePercent: 10,
  },
  {
    code: "purchase_8_reduced",
    nameJa: "課税仕入 8% (軽減)",
    nameEn: "Taxable purchases 8% (reduced)",
    group: "purchase",
    ratePercent: 8,
  },
  {
    code: "purchase_return_10",
    nameJa: "課税仕入返還 10%",
    nameEn: "Purchase returns 10%",
    group: "purchase_return",
    ratePercent: 10,
  },
  {
    code: "purchase_return_8_reduced",
    nameJa: "課税仕入返還 8% (軽減)",
    nameEn: "Purchase returns 8% (reduced)",
    group: "purchase_return",
    ratePercent: 8,
  },
  {
    code: "purchase_non_taxable",
    nameJa: "非課税仕入",
    nameEn: "Non-taxable purchases",
    group: "purchase",
    ratePercent: 0,
  },
  {
    code: "not_taxable",
    nameJa: "不課税",
    nameEn: "Not subject to tax",
    group: "outside",
    ratePercent: 0,
  },
  {
    code: "outside_scope",
    nameJa: "対象外",
    nameEn: "Outside the scope",
    group: "outside",
    ratePercent: 0,
  },
];
