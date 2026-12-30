import type { LedgerTaxCategory } from "@kiji-kinetics/ledger-contracts";

export const PLAIN_PACK_VERSION = 1;

export const PLAIN_TAX_CATEGORIES: readonly LedgerTaxCategory[] = [
  {
    code: "none",
    nameJa: "税なし",
    nameEn: "No tax",
    group: "outside",
    ratePercent: 0,
  },
];
