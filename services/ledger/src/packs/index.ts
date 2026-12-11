// The country packs of the engine. The core reads a pack only through
// `ledgerPack`; no tax rate, account name or file format of a country is in
// the core.
import {
  jpChartTemplate,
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
  // 電子帳簿保存法 (スキャナ保存): 200 dpi in colour, about 3.87 million
  // pixels for an A4 page; input within the business cycle (at most about 2
  // months) and then about 7 business days.
  scannerRule: { minPixels: 3_870_000, inputMonths: 2, inputBusinessDays: 7 },
  chart: jpChartTemplate,
};

/** A pack with no tax: the app gives its own chart at the setup. */
const PLAIN: LedgerPackData = {
  version: PLAIN_PACK_VERSION,
  taxCategories: PLAIN_TAX_CATEGORIES,
  invoiceStates: [],
  scannerRule: null,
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
