const FRAME_METHODS = [
  "card",
  "konbini",
  "bank_transfer",
  "pay_easy",
  "paypay",
  "rakuten_pay",
  "merpay",
  "au_pay",
  "d_barai",
  "paidy",
] as const;
export type CheckoutMethod = (typeof FRAME_METHODS)[number];

export const KONBINI_STORES = [
  "seven_eleven",
  "lawson",
  "family_mart",
  "ministop",
  "daily_yamazaki",
  "seicomart",
] as const;
export type KonbiniStore = (typeof KONBINI_STORES)[number];

export const PAYER_FIELDS = [
  "familyName",
  "givenName",
  "familyNameKana",
  "givenNameKana",
  "email",
  "phone",
  "konbiniStore",
] as const;
export type PayerField = (typeof PAYER_FIELDS)[number];
export type Payer = { readonly [Field in PayerField]?: string };

export type MethodOption = {
  readonly method: CheckoutMethod;
  readonly fields: readonly PayerField[];
};

export type VoucherCode = Readonly<{
  stores: readonly KonbiniStore[];
  paymentCode: string | null;
  confirmationCode: string | null;
}>;

export type NextStep =
  | {
      readonly kind: "voucher";
      readonly payBy: string | null;
      readonly instructionsUrl: string | null;
      readonly codes: readonly VoucherCode[];
    }
  | {
      readonly kind: "bank_details";
      readonly payBy: string | null;
      readonly instructionsUrl: string | null;
      readonly bankName: string;
      readonly branchName: string;
      readonly accountType: string;
      readonly accountNumber: string;
      readonly accountHolder: string;
    }
  | { readonly kind: "redirect"; readonly url: string };

export function isCheckoutMethod(value: unknown): value is CheckoutMethod {
  return FRAME_METHODS.some((method) => method === value);
}
