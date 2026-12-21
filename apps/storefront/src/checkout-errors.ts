// What the buyer reads when the commerce engine refuses a checkout step.
import type { CommerceClientError } from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";

export const PAYMENT_UNAVAILABLE: Readonly<Record<Language, string>> = {
  en: "This shop cannot take card payments right now. Your order was not placed, and you were not charged.",
  ja: "このお店では現在カード決済をご利用いただけません。ご注文は確定しておらず、請求もされていません。",
};

export function buyerClientError(error: CommerceClientError): string {
  if (error.kind === "invalid_response")
    return "The store's reply could not be read. Try again.";
  return error.message.length === 0
    ? "Something went wrong. Try again."
    : `${error.message} Try again.`;
}

export function shippingCheckoutError(error: CommerceClientError): string {
  return error.kind === "rejected" &&
    error.error.code === "resource_relationship_invalid" &&
    error.error.field === "buyerCheckout.shippingServiceAvailability"
    ? "Delivery is temporarily unavailable. Try again later."
    : buyerClientError(error);
}

/**
 * A refused payment session. The engine refuses the payment binding when the
 * shop has no payment account that can charge a card: a retry cannot help, so
 * the buyer learns that no order was placed.
 */
export function paymentSessionError(
  error: CommerceClientError,
  language: Language,
): string {
  return error.kind === "rejected" &&
    error.error.code === "resource_relationship_invalid" &&
    error.error.field === "buyerCheckout.paymentBinding"
    ? PAYMENT_UNAVAILABLE[language]
    : buyerClientError(error);
}

export function isQuoteExpiredError(error: CommerceClientError): boolean {
  return (
    error.kind === "rejected" && error.error.code === "checkout_quote_expired"
  );
}

const REFUSED_CODE: Readonly<
  Record<string, Readonly<Record<Language, string>>>
> = {
  "discount.code.unknown": {
    en: "We do not know the code {code}.",
    ja: "コード「{code}」が見つかりません。",
  },
  "discount.code.unavailable": {
    en: "The code {code} is not valid now.",
    ja: "コード「{code}」は現在ご利用いただけません。",
  },
  "discount.code.conditions": {
    en: "The code {code} does not apply to this order.",
    ja: "コード「{code}」は、このご注文にはご利用いただけません。",
  },
  "discount.code.exhausted": {
    en: "The code {code} is used up.",
    ja: "コード「{code}」は、ご利用の上限に達しました。",
  },
  "discount.code.used": {
    en: "You already used the code {code}.",
    ja: "コード「{code}」は、すでにご利用済みです。",
  },
};

/**
 * The rule that the engine named when it refused a step, such as
 * `checkout.gift`; undefined: it named none.
 */
export function refusedField(error: CommerceClientError): string | undefined {
  return error.kind === "rejected" && "field" in error.error
    ? error.error.field
    : undefined;
}

/** Why the engine refused the buyer's discount code; undefined: it did not. */
export function discountCodeError(
  error: CommerceClientError,
  code: string | undefined,
  language: Language,
): string | undefined {
  const field = refusedField(error);
  if (code === undefined || field === undefined) return undefined;
  return REFUSED_CODE[field]?.[language].replace("{code}", code);
}
