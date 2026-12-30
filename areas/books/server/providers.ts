import type { AddLedgerSubAccount } from "@kiji-kinetics/ledger-contracts";

export type SubAccount = Omit<AddLedgerSubAccount, "accountCode">;

const SQUARE = { code: "square", nameJa: "Square", nameEn: "Square" } as const;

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

const FEE_CATEGORIES: Readonly<Record<string, string>> = {
  square: "purchase_non_taxable",
};

export function providerSubAccount(provider: string): SubAccount {
  const known = PROVIDERS[provider];
  if (known !== undefined) return { ...known, role: "payment_provider" };
  const code = provider
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/gu, "_")
    .slice(0, 64);
  return { code, nameJa: provider, nameEn: provider, role: "payment_provider" };
}

export function providerFeeSubAccount(provider: string): SubAccount {
  const sub = providerSubAccount(provider);
  const category = FEE_CATEGORIES[sub.code];
  return category === undefined
    ? sub
    : { ...sub, defaultTaxCategory: category };
}

export const BANK_LINE_PROVIDERS: readonly (readonly [RegExp, string])[] = [
  [/KOMOJU|コモジュ|ｺﾓｼﾞｭ|DEGICA|デジカ|ﾃﾞｼﾞｶ/iu, "komoju_online"],
  [/STERA|ステラ|ｽﾃﾗ/iu, "gmo_stera"],
  [/GMO|ジーエムオー|ｼﾞｰｴﾑｵｰ|ｼﾞ-ｴﾑｵ-/iu, "gmo_pg_online"],
];

export const BANK_LINE_RECEIVABLES: ReadonlySet<string> = new Set(
  BANK_LINE_PROVIDERS.map(([, provider]) => providerSubAccount(provider).code),
);
