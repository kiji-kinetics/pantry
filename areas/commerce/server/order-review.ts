// The Orders reads of Plan 98 Slice 3: the items that need a person, and the
// payments of one order with their method. The Orders page and Sous Chef read
// the same values, so a person and the agent see one list.
import type {
  CommerceAdminClient,
  CommerceOrderRecordV1,
} from "@kiji-kinetics/commerce-client";
import type {
  OrderPaymentsView,
  OrdersNeedingReview,
  ProviderRefundView,
  ReviewDispute,
} from "@kiji-kinetics/control-api";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  paymentRefundableMinor,
  takesProviderRefundRecord,
} from "./order-refund-action";

export type OrderReadError = Readonly<{
  code: "commerce_unavailable" | "commerce_order_not_found";
}>;

/** The open captures with no order and the open disputes, the oldest first. */
export async function readOrdersNeedingReview(
  client: CommerceAdminClient,
  merchantId: string,
): Promise<Result<OrdersNeedingReview, OrderReadError>> {
  const [captures, disputes] = await Promise.all([
    client.listUnplacedCaptures(merchantId),
    client.listPaymentDisputes(merchantId),
  ]);
  if (!captures.ok || !disputes.ok)
    return { ok: false, error: { code: "commerce_unavailable" } };
  return {
    ok: true,
    value: {
      captures: captures.value.captures.flatMap((capture) =>
        capture.lifecycle.state === "capture_unplaced"
          ? [
              {
                paymentAttemptId: capture.paymentAttemptId,
                revision: capture.revision,
                amount: capture.amount,
                providerPaymentReference: capture.providerPaymentReference,
                reason: capture.reason,
                openedAt: capture.openedAt,
              },
            ]
          : [],
      ),
      disputes: disputes.value.disputes.flatMap((dispute): ReviewDispute[] => {
        const lifecycle = dispute.lifecycle;
        if (lifecycle.state === "action_required")
          return [
            {
              disputeId: dispute.disputeId,
              orderId: dispute.orderId,
              paymentId: dispute.paymentId,
              amount: dispute.amount,
              reason: dispute.reason,
              state: lifecycle.state,
              observedAt: lifecycle.observedAt,
              responseDueAt: lifecycle.responseDueAt,
            },
          ];
        if (lifecycle.state === "under_review")
          return [
            {
              disputeId: dispute.disputeId,
              orderId: dispute.orderId,
              paymentId: dispute.paymentId,
              amount: dispute.amount,
              reason: dispute.reason,
              state: lifecycle.state,
              observedAt: lifecycle.observedAt,
              responseDueAt: null,
            },
          ];
        return [];
      }),
    },
  };
}

/** One order with its payments and fulfilments, or why the read failed. */
export async function readOrderRecord(
  client: CommerceAdminClient,
  merchantId: string,
  orderId: string,
): Promise<Result<CommerceOrderRecordV1, OrderReadError>> {
  const record = await client.readOrderRecord(merchantId, orderId);
  if (record.ok) return record;
  return {
    ok: false,
    error: {
      code:
        record.error.kind === "http" && record.error.status === 404
          ? "commerce_order_not_found"
          : "commerce_unavailable",
    },
  };
}

/** The payments of one order, with the method that the buyer paid with. */
export async function readOrderPayments(
  client: CommerceAdminClient,
  merchantId: string,
  orderId: string,
): Promise<Result<OrderPaymentsView, OrderReadError>> {
  const record = await readOrderRecord(client, merchantId, orderId);
  if (!record.ok) return record;
  return {
    ok: true,
    value: {
      orderId: record.value.order.id,
      orderRevision: record.value.order.revision,
      payments: record.value.payments.map((payment) => ({
        paymentId: payment.id,
        method: payment.method ?? null,
        state: payment.lifecycle.state,
        amount: payment.amount,
        refundedMinor:
          payment.amount.amountMinor - paymentRefundableMinor(payment),
        takesProviderRefundRecord: takesProviderRefundRecord(payment),
      })),
      providerRefunds: providerRefunds(record.value),
    },
  };
}

/** The refunds that staff recorded from the provider's dashboard, the oldest first. */
function providerRefunds(
  record: CommerceOrderRecordV1,
): readonly ProviderRefundView[] {
  const currency = record.order.totals.total.currency;
  return record.refundAttempts
    .flatMap((attempt): ProviderRefundView[] => {
      const lifecycle = attempt.lifecycle;
      if (
        lifecycle.state !== "succeeded" ||
        !lifecycle.providerRefundReference.startsWith("provider:")
      )
        return [];
      const allocation = attempt.allocation;
      const amountMinor =
        allocation.shippingAllocation.amountMinor +
        [
          ...allocation.lineAllocations,
          ...allocation.taxAllocations,
          ...allocation.dutyAllocations,
        ].reduce((sum, part) => sum + part.amount.amountMinor, 0);
      return [
        {
          paymentId: attempt.paymentId,
          reference: lifecycle.providerRefundReference.slice(
            "provider:".length,
          ),
          amount: { amountMinor, currency },
          refundedAt: lifecycle.refundedAt,
        },
      ];
    })
    .sort((first, second) => first.refundedAt.localeCompare(second.refundedAt));
}
