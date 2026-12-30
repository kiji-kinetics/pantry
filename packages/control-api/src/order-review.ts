import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

/**
 * The Orders items that need a person (Plan 98): payments that the provider
 * took and that placed no order, and the open disputes of buyers. An item
 * names money and ids, never the buyer.
 */

type Money = Readonly<{ amountMinor: number; currency: string }>;

export type ReviewCapture = Readonly<{
  paymentAttemptId: string;
  /** The revision that a resolution names; a later one is refused. */
  revision: number;
  amount: Money;
  /** The provider's payment, to find it in the provider's dashboard. */
  providerPaymentReference: string;
  /**
   * Why no order was placed: `checkout_expired`, or the refusal's code. A
   * refund with no answer for a day has `refund_unanswered`.
   */
  reason: string;
  openedAt: string;
}>;

export type ReviewDispute = Readonly<{
  disputeId: string;
  orderId: string;
  paymentId: string;
  amount: Money;
  reason: string;
  state: "action_required" | "under_review";
  observedAt: string;
  /** The provider's deadline for evidence; null while it reviews. */
  responseDueAt: string | null;
}>;

export type OrdersNeedingReview = Readonly<{
  captures: readonly ReviewCapture[];
  disputes: readonly ReviewDispute[];
}>;

/** One payment of an order, as the order page shows it. */
export type OrderPaymentView = Readonly<{
  paymentId: string;
  /** `card`, `konbini`, `bank_transfer`, …; null for cash or a card reader. */
  method: string | null;
  state: string;
  amount: Money;
  refundedMinor: number;
  /** Staff may record a refund that they made in KOMOJU's dashboard. */
  takesProviderRefundRecord: boolean;
}>;

/** A refund that staff made in the provider's dashboard and recorded here. */
export type ProviderRefundView = Readonly<{
  paymentId: string;
  reference: string;
  amount: Money;
  refundedAt: string;
}>;

export type OrderPaymentsView = Readonly<{
  orderId: string;
  orderRevision: number;
  payments: readonly OrderPaymentView[];
  providerRefunds: readonly ProviderRefundView[];
}>;

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isMoney(value: unknown): value is Money {
  return (
    isRecord(value) &&
    isNonNegativeInteger(value.amountMinor) &&
    isText(value.currency)
  );
}

function isReviewCapture(value: unknown): value is ReviewCapture {
  return (
    isRecord(value) &&
    isText(value.paymentAttemptId) &&
    isNonNegativeInteger(value.revision) &&
    isMoney(value.amount) &&
    isText(value.providerPaymentReference) &&
    isText(value.reason) &&
    isText(value.openedAt)
  );
}

function isReviewDispute(value: unknown): value is ReviewDispute {
  return (
    isRecord(value) &&
    isText(value.disputeId) &&
    isText(value.orderId) &&
    isText(value.paymentId) &&
    isMoney(value.amount) &&
    isText(value.reason) &&
    (value.state === "action_required" || value.state === "under_review") &&
    isText(value.observedAt) &&
    (value.responseDueAt === null || isText(value.responseDueAt))
  );
}

export function parseOrdersNeedingReview(value: unknown): OrdersNeedingReview {
  if (
    !isRecord(value) ||
    !Array.isArray(value.captures) ||
    !value.captures.every(isReviewCapture) ||
    !Array.isArray(value.disputes) ||
    !value.disputes.every(isReviewDispute)
  )
    throw new Error("The review list is not valid.");
  return { captures: value.captures, disputes: value.disputes };
}

function isOrderPayment(value: unknown): value is OrderPaymentView {
  return (
    isRecord(value) &&
    isText(value.paymentId) &&
    (value.method === null || isText(value.method)) &&
    isText(value.state) &&
    isMoney(value.amount) &&
    isNonNegativeInteger(value.refundedMinor) &&
    typeof value.takesProviderRefundRecord === "boolean"
  );
}

function isProviderRefund(value: unknown): value is ProviderRefundView {
  return (
    isRecord(value) &&
    isText(value.paymentId) &&
    isText(value.reference) &&
    isMoney(value.amount) &&
    isText(value.refundedAt)
  );
}

export function parseOrderPaymentsView(value: unknown): OrderPaymentsView {
  if (
    !isRecord(value) ||
    !isText(value.orderId) ||
    !isNonNegativeInteger(value.orderRevision) ||
    !Array.isArray(value.payments) ||
    !value.payments.every(isOrderPayment) ||
    !Array.isArray(value.providerRefunds) ||
    !value.providerRefunds.every(isProviderRefund)
  )
    throw new Error("The order's payments are not valid.");
  return {
    orderId: value.orderId,
    orderRevision: value.orderRevision,
    payments: value.payments,
    providerRefunds: value.providerRefunds,
  };
}
