// The country packs of the engine. The core reads a pack only through
// `ledgerPack`; no tax rate, account name or file format of a country is in
// the core.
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
  // 電子帳簿保存法 (スキャナ保存, 施行規則 2(6)(i)): 200 dpi in colour, about
  // 3.87 million pixels for an A4 page; input within about 7 business days
  // (イ), or, with the shop's office rule, within the business cycle (at most
  // about 2 months) and then about 7 business days (ロ).
  scannerRule: { minPixels: 3_870_000, inputMonths: 2, inputBusinessDays: 7 },
  timeZone: "Asia/Tokyo",
  language: "ja",
  // 青色申告 of a sole proprietor: 事業主借 and 事業主貸 close into 元入金.
  yearEndAccounts: (form) =>
    form === "sole_proprietor" ? ["owner_contributions", "owner_drawings"] : [],
  // 現金過不足 goes to 雑収入 (over) or 雑損失 (short) at the month close.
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

/** A pack with no tax: the app gives its own chart at the setup. */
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
