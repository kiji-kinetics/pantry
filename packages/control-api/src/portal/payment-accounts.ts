import { isRecord } from "@kiji-kinetics/std";

/** The words for each online payment method of Kiji Checkout (Plan 98). */
export const PAYMENT_METHOD_LABELS = {
  card: "Card",
  konbini: "Konbini",
  bank_transfer: "Bank transfer",
  pay_easy: "Pay-easy",
  paypay: "PayPay",
  rakuten_pay: "Rakuten Pay",
  merpay: "Merpay",
  au_pay: "au PAY",
  d_barai: "d Barai",
  paidy: "Paidy",
} as const;

/** The words of a method; an unknown method keeps its name. */
export function paymentMethodLabel(method: string): string {
  return Object.hasOwn(PAYMENT_METHOD_LABELS, method)
    ? PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS]
    : method;
}

/** Routes in words, such as "Card: payment_binding_primary_online". */
export function paymentRoutesText(
  routes: readonly Readonly<{
    method: string;
    paymentProviderBindingId: string;
  }>[],
): string {
  return routes.length === 0
    ? "No method"
    : routes
        .map(
          (route) =>
            `${paymentMethodLabel(route.method)}: ${route.paymentProviderBindingId}`,
        )
        .join(", ");
}

/**
 * The shop's own KOMOJU account (Plan 98). It holds no key but the
 * publishable one: Commerce keeps the secret key and the webhook secret.
 */
export type KomojuPaymentAccount = Readonly<{
  publishableKey: string;
  environment: "development" | "production";
  methods: readonly string[];
  /** Whole days that a konbini voucher or a bank transfer waits. */
  offlinePaymentDays: number;
  /** The address to enter in KOMOJU's dashboard. */
  webhookUrl: string;
  updatedAt: string;
}>;

export function parseKomojuAccount(raw: unknown): KomojuPaymentAccount {
  if (
    !isRecord(raw) ||
    raw.provider !== "komoju" ||
    typeof raw.publishableKey !== "string" ||
    (raw.environment !== "development" && raw.environment !== "production") ||
    !Array.isArray(raw.methods) ||
    !raw.methods.every((method: unknown) => typeof method === "string") ||
    typeof raw.offlinePaymentDays !== "number" ||
    typeof raw.webhookUrl !== "string" ||
    typeof raw.updatedAt !== "string"
  )
    throw unexpected();
  return {
    publishableKey: raw.publishableKey,
    environment: raw.environment,
    methods: raw.methods,
    offlinePaymentDays: raw.offlinePaymentDays,
    webhookUrl: raw.webhookUrl,
    updatedAt: raw.updatedAt,
  };
}

export function unexpected(): Error {
  return new Error("The shop answered in an unexpected form.");
}
