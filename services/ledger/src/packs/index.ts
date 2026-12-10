// The country packs of the engine. The core reads a pack only through
// `ledgerPack`; no tax rate, account name or file format of a country is in
// the core.
import type { LedgerPack } from "@kiji-kinetics/ledger-contracts";

import { jpChart } from "./jp/chart.ts";
import { JP_INVOICE_STATES, JP_TAX_CATEGORIES } from "./jp/tax.ts";
import type { LedgerPackData } from "./pack.ts";

const JP: LedgerPackData = {
  taxCategories: JP_TAX_CATEGORIES,
  invoiceStates: JP_INVOICE_STATES,
  chart: jpChart,
};

/** A pack with no tax: the app gives its own chart at the setup. */
const PLAIN: LedgerPackData = {
  taxCategories: [
    {
      code: "none",
      nameJa: "税なし",
      nameEn: "No tax",
      group: "outside",
      ratePercent: 0,
    },
  ],
  invoiceStates: [],
  chart: () => undefined,
};

const PACKS: Readonly<Record<LedgerPack, LedgerPackData>> = {
  jp: JP,
  plain: PLAIN,
};

export function ledgerPack(pack: LedgerPack): LedgerPackData {
  return PACKS[pack];
}

export type { LedgerPackData } from "./pack.ts";
