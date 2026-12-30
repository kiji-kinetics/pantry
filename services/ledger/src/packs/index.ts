import {
  jpChartTemplate,
  jpStatementLayout,
  type LedgerPack,
} from "@kiji-kinetics/ledger-contracts";

import {
  JP_INVOICE_STATES,
  JP_PACK_VERSION,
  JP_TAX_CATEGORIES,
} from "./jp/tax.ts";
import type { LedgerPackData } from "./pack.ts";
import { PLAIN_PACK_VERSION, PLAIN_TAX_CATEGORIES } from "./plain.ts";

const JP: LedgerPackData = {
  version: JP_PACK_VERSION,
  taxCategories: JP_TAX_CATEGORIES,
  invoiceStates: JP_INVOICE_STATES,
  scannerRule: { minPixels: 3_870_000, inputMonths: 2, inputBusinessDays: 7 },
  timeZone: "Asia/Tokyo",
  language: "ja",
  yearEndAccounts: (form) =>
    form === "sole_proprietor" ? ["owner_contributions", "owner_drawings"] : [],
  temporaryAccounts: [
    {
      code: "cash_over_short",
      gainCode: "miscellaneous_income",
      lossCode: "miscellaneous_loss",
      memo: "現金過不足の振替",
      taxCategory: "outside_scope",
    },
  ],
  chart: jpChartTemplate,
  statements: jpStatementLayout,
};

const PLAIN: LedgerPackData = {
  version: PLAIN_PACK_VERSION,
  taxCategories: PLAIN_TAX_CATEGORIES,
  invoiceStates: [],
  scannerRule: null,
  timeZone: "UTC",
  language: "en",
  yearEndAccounts: () => [],
  temporaryAccounts: [],
  chart: () => undefined,
  statements: () => undefined,
};

const PACKS: Readonly<Record<LedgerPack, LedgerPackData>> = {
  jp: JP,
  plain: PLAIN,
};

export function ledgerPack(pack: LedgerPack): LedgerPackData {
  return PACKS[pack];
}

export type { LedgerPackData } from "./pack.ts";
