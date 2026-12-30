import {
  commercePickupCode,
  type CommerceCounterCashTenderV1,
} from "@kiji-kinetics/commerce-client";
import type {
  Checkout,
  CheckoutPaymentAttempt,
} from "@kiji-kinetics/commerce-contracts";
import type {
  CounterRegisterPaymentMethod,
  CounterSaleState,
} from "@kiji-kinetics/control-api";
import type { CounterSaleReadback } from "@kiji-kinetics/area-cafe-contract/server/counter-sale";

export function readCounterSale(
  input: Readonly<{
    checkout: Checkout;
    paymentAttempt: CheckoutPaymentAttempt | null;
    manualTender?: CommerceCounterCashTenderV1 | null;
  }>,
): CounterSaleReadback {
  const { checkout, paymentAttempt, manualTender } = input;
  const state = classify(checkout, paymentAttempt);
  const orderId =
    checkout.lifecycle.state === "accepted"
      ? checkout.lifecycle.orderId
      : null;
  const captured =
    paymentAttempt?.lifecycle.state === "captured"
      ? paymentAttempt.lifecycle
      : null;
  const extra: {
    pickupCode?: string | null;
    paymentMethod?: CounterRegisterPaymentMethod | null;
    tenderBrand?: string | null;
    providerRefundable?: boolean | null;
    manualTender?: Readonly<{
      cashReceivedMinor: number | null;
      changeDueMinor: number | null;
      currency: string;
    }> | null;
  } = {};
  if (orderId !== null) {
    extra.pickupCode = commercePickupCode(orderId);
  }
  if (captured?.paymentMethod !== undefined) {
    extra.paymentMethod = captured.paymentMethod;
  }
  if (captured?.tenderBrand !== undefined) {
    extra.tenderBrand = captured.tenderBrand;
  }
  if (captured?.providerRefundable !== undefined) {
    extra.providerRefundable = captured.providerRefundable;
  }
  if (manualTender !== undefined && manualTender !== null) {
    extra.manualTender = {
      cashReceivedMinor: manualTender.cashReceivedMinor,
      changeDueMinor: manualTender.changeDueMinor,
      currency: checkout.lifecycle.quote?.totals.total.currency ?? "JPY",
    };
  }
  return {
    schemaVersion: "pantry.counter-sale.v1",
    checkoutId: checkout.checkoutId,
    pantryLocationId:
      checkout.source.kind === "point_of_sale"
        ? checkout.source.pantryLocationId
        : "",
    revision: checkout.revision,
    state,
    collectable: state === "awaiting_collection" || state === "declined",
    recoverable: recoverableAttempt(paymentAttempt, state),
    quote: quoteOf(checkout),
    orderId,
    capturedPaymentReference: captured?.providerPaymentReference ?? null,
    ...extra,
  };
}

function classify(
  checkout: Checkout,
  paymentAttempt: CheckoutPaymentAttempt | null,
): CounterSaleState {
  if (checkout.lifecycle.state === "accepted") return "complete";
  if (paymentAttempt === null) {
    return checkout.lifecycle.state === "expired"
      ? "expired"
      : "awaiting_collection";
  }
  switch (paymentAttempt.lifecycle.state) {
    case "pending":
      return "collecting";
    case "processing":
      return "collecting";
    case "indeterminate":
      return "submission_unknown";
    case "declined":
      return checkout.lifecycle.state === "expired" ? "expired" : "declined";
    case "captured":
      return "captured_unplaced";
  }
}

function recoverableAttempt(
  paymentAttempt: CheckoutPaymentAttempt | null,
  state: CounterSaleState,
): CounterSaleReadback["recoverable"] {
  if (paymentAttempt === null) return null;
  if (state !== "submission_unknown" && state !== "collecting") return null;
  const lifecycle = paymentAttempt.lifecycle;
  return lifecycle.state === "indeterminate" || lifecycle.state === "processing"
    ? {
        paymentAttemptId: paymentAttempt.paymentAttemptId,
        reasonCode: lifecycle.reasonCode,
        reconcileAfter: lifecycle.reconcileAfter,
      }
    : null;
}

function quoteOf(checkout: Checkout): CounterSaleReadback["quote"] {
  const quote = checkout.lifecycle.quote;
  return quote === undefined
    ? null
    : {
        quoteDigest: quote.quoteDigest,
        checkoutRevision: quote.checkoutRevision,
        lineCount: quote.lines.length,
        amount: quote.totals.total,
      };
}
