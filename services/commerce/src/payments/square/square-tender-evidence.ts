import type { InPersonPaymentMethod } from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

export type SquareTenderEvidence = Readonly<{
  paymentMethod: InPersonPaymentMethod;
  tenderBrand: string;
  providerRefundable: boolean;
}>;

export function squareTenderEvidence(
  payment: Readonly<Record<string, unknown>>,
): SquareTenderEvidence | undefined {
  if (payment.source_type === "WALLET") {
    if (!isRecord(payment.wallet_details)) return undefined;
    return {
      paymentMethod: "qr_code",
      tenderBrand: textOr(payment.wallet_details.brand, "WALLET"),
      providerRefundable: true,
    };
  }
  if (payment.source_type !== "CARD") return undefined;
  const card =
    isRecord(payment.card_details) && isRecord(payment.card_details.card)
      ? payment.card_details.card
      : undefined;
  const cardBrand = textOr(card?.card_brand, "CARD");
  const felica =
    isRecord(payment.electronic_money_details) &&
    isRecord(payment.electronic_money_details.felica_details)
      ? payment.electronic_money_details.felica_details
      : undefined;
  if (cardBrand === "FELICA" || felica !== undefined) {
    return {
      paymentMethod: "felica",
      tenderBrand: textOr(felica?.felica_brand, "FELICA"),
      providerRefundable: false,
    };
  }
  return {
    paymentMethod: "card",
    tenderBrand: cardBrand,
    providerRefundable: true,
  };
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, 64)
    : fallback;
}
