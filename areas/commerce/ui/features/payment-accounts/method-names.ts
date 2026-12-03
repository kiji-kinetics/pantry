import type { Language } from "@kiji-kinetics/std/language";
import {
  PAYMENT_METHOD_LABELS,
  paymentMethodLabel,
} from "@kiji-kinetics/control-api/portal/payment-accounts";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

type PaymentMethod = keyof typeof PAYMENT_METHOD_LABELS;

/**
 * The Japanese name of each online payment method (Plan 101). The English
 * names stay in `PAYMENT_METHOD_LABELS`, which the server and the agent read
 * too. A brand keeps its own spelling.
 */
const JAPANESE_METHOD_NAMES: Readonly<Record<PaymentMethod, string>> = {
  card: "カード",
  konbini: "コンビニ",
  bank_transfer: "銀行振込",
  pay_easy: "ペイジー",
  paypay: "PayPay",
  rakuten_pay: "楽天ペイ",
  merpay: "メルペイ",
  au_pay: "au PAY",
  d_barai: "d払い",
  paidy: "Paidy",
};

/**
 * The name of a payment method in the Portal's language, such as "Konbini" or
 * "コンビニ". An unknown method keeps its name.
 */
export function paymentMethodName(
  method: string,
  language: Language = portalLanguage(),
): string {
  if (language === "ja" && Object.hasOwn(JAPANESE_METHOD_NAMES, method))
    return JAPANESE_METHOD_NAMES[method as PaymentMethod];
  return paymentMethodLabel(method);
}
