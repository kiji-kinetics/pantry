/**
 * The payment methods of the frame: each method of the engine, and the two
 * wallets of the device that pay through the same card payment.
 */
const FRAME_METHODS = [
  "card",
  "apple_pay",
  "google_pay",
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

/** What a method can need from the buyer. The engine keeps none of it. */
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

/** A method that can pay this checkout, and what it needs from the buyer. */
export type MethodOption = {
  readonly method: CheckoutMethod;
  readonly fields: readonly PayerField[];
};

/** One code to pay with, and the stores that take it. */
export type VoucherCode = Readonly<{
  stores: readonly KonbiniStore[];
  paymentCode: string | null;
  confirmationCode: string | null;
}>;

/** What the buyer does next, for a method with no fields of its own. */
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
