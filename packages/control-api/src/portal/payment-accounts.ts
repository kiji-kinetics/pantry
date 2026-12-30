import { isRecord } from "@kiji-kinetics/std";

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

export function paymentMethodLabel(method: string): string {
  return Object.hasOwn(PAYMENT_METHOD_LABELS, method)
    ? PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS]
    : method;
}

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

export type KomojuPaymentAccount = Readonly<{
  publishableKey: string;
  environment: "development" | "production";
  methods: readonly string[];
  offlinePaymentDays: number;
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
