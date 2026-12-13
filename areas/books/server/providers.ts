// The sub-accounts of a payment provider (Plan 110): one under 売掛金 for the
// money that the provider owes the shop, which the day close debits and the
// payout clears, and one under 支払手数料 for the provider's fees, with the
// tax category of those fees.
import type { AddLedgerSubAccount } from "@kiji-kinetics/ledger-contracts";

export type SubAccount = Omit<AddLedgerSubAccount, "accountCode">;

const SQUARE = { code: "square", nameJa: "Square", nameEn: "Square" } as const;

/**
 * Each payment kind of the commerce engine, by the account that pays the
 * shop out. Square takes the card reader, Point of Sale and online payments
 * in one account; the payouts name the provider itself (`square`).
 */
const PROVIDERS: Readonly<
  Record<string, Pick<SubAccount, "code" | "nameJa" | "nameEn">>
> = {
  square: SQUARE,
  square_terminal: SQUARE,
  square_online: SQUARE,
  square_pos: SQUARE,
  stripe_online: { code: "stripe", nameJa: "Stripe", nameEn: "Stripe" },
  komoju_online: { code: "komoju", nameJa: "KOMOJU", nameEn: "KOMOJU" },
  gmo_pg_online: {
    code: "gmo_pg",
    nameJa: "GMOペイメントゲートウェイ",
    nameEn: "GMO Payment Gateway",
  },
  gmo_stera: { code: "gmo_stera", nameJa: "stera", nameEn: "stera" },
};

/**
 * The tax category of a provider's fees. A Square payment fee carries no
 * consumption tax for each payment type (card, IC and QR; Square states
 * this). A provider with no category here takes the one of 支払手数料.
 */
const FEE_CATEGORIES: Readonly<Record<string, string>> = {
  square: "purchase_non_taxable",
};

/** The sub-account of a provider: its own code, or a code made of its name. */
export function providerSubAccount(provider: string): SubAccount {
  const known = PROVIDERS[provider];
  if (known !== undefined) return { ...known, role: "payment_provider" };
  const code = provider
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/gu, "_")
    .slice(0, 64);
  return { code, nameJa: provider, nameEn: provider, role: "payment_provider" };
}

/** The sub-account of a provider under 支払手数料, with its fees' category. */
export function providerFeeSubAccount(provider: string): SubAccount {
  const sub = providerSubAccount(provider);
  const category = FEE_CATEGORIES[sub.code];
  return category === undefined
    ? sub
    : { ...sub, defaultTaxCategory: category };
}

/**
 * The payment kinds whose payouts the engine does not read, by the bank
 * text: each payout reaches the books as a line of a bank statement.
 */
export const BANK_LINE_PROVIDERS: readonly (readonly [RegExp, string])[] = [
  [/KOMOJU|コモジュ|ｺﾓｼﾞｭ|DEGICA|デジカ|ﾃﾞｼﾞｶ/iu, "komoju_online"],
  [/STERA|ステラ|ｽﾃﾗ/iu, "gmo_stera"],
  [/GMO|ジーエムオー|ｼﾞｰｴﾑｵｰ|ｼﾞ-ｴﾑｵ-/iu, "gmo_pg_online"],
];

/** The sub-accounts of 売掛金 that the bank line of such a payout clears. */
export const BANK_LINE_RECEIVABLES: ReadonlySet<string> = new Set(
  BANK_LINE_PROVIDERS.map(([, provider]) => providerSubAccount(provider).code),
);
