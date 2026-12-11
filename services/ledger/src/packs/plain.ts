// The pack with no tax (Plan 110): one category for each line.
import type { LedgerTaxCategory } from "@kiji-kinetics/ledger-contracts";

/** The version of the plain pack; raise it with each new code. */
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
