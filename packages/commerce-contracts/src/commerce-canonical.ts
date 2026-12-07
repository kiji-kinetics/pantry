import { normalizeCommerceTimestamp } from "./commerce-timestamp.ts";
import type { CommerceValidationError } from "./records/commerce-records.ts";
import type { Money } from "./records/money.ts";

/**
 * The value checks that the supplier payouts share. Each throws
 * `CommerceRejection` with the code of the refused value.
 */
export class CommerceRejection extends Error {
  readonly error: CommerceValidationError;

  constructor(error: CommerceValidationError) {
    super(error.code);
    this.error = error;
    this.name = "CommerceRejection";
  }
}

export function rejectCommerce(error: CommerceValidationError): never {
  throw new CommerceRejection(error);
}

export function commerceTimestamp(value: string): string {
  const normalized = normalizeCommerceTimestamp(value);
  if (normalized === null) rejectCommerce({ code: "invalid_timestamp" });
  return normalized;
}

function currencyCode(value: string): string {
  if (!/^[A-Z]{3}$/.test(value)) rejectCommerce({ code: "invalid_currency" });
  return value;
}

export function money(amountMinor: number, currency: string): Money {
  return { amountMinor, currency: currencyCode(currency) };
}

export function ensureNonNegative(value: Money): Money {
  if (value.amountMinor < 0) rejectCommerce({ code: "negative_money" });
  return value;
}
