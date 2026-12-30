import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

type Money = Readonly<{ amountMinor: number; currency: string }>;

export type ReviewCapture = Readonly<{
  paymentAttemptId: string;
  revision: number;
  amount: Money;
  providerPaymentReference: string;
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
  responseDueAt: string | null;
}>;

export type OrdersNeedingReview = Readonly<{
  captures: readonly ReviewCapture[];
  disputes: readonly ReviewDispute[];
}>;

export type OrderPaymentView = Readonly<{
  paymentId: string;
  method: string | null;
  state: string;
  amount: Money;
  refundedMinor: number;
  takesProviderRefundRecord: boolean;
}>;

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
