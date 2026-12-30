import {
  parseOrderPackingSlip,
  parseOrderPaymentsView,
  parseOrdersNeedingReview,
  parseOrderTimes,
  parseSalesTimeline,
  type OrderPackingSlip,
  type OrderPaymentsView,
  type OrdersNeedingReview,
  type OrderTimesWindow,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";
import {
  parseCommerceActionRecordResponse,
  type CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  controlPath,
  periodPath,
} from "@kiji-kinetics/control/portal/control-paths";
import type { PeriodWindow } from "@kiji-kinetics/ui/index";

export async function readOrderTimes(
  organisationId: string,
  window: PeriodWindow,
  signal: AbortSignal,
): Promise<OrderTimesWindow> {
  return parseOrderTimes(
    await controlRead(
      periodPath(organisationId, "commerce/order-times", window),
      signal,
    ),
  );
}

export async function readSalesTimeline(
  organisationId: string,
  window: PeriodWindow,
  signal: AbortSignal,
): Promise<SalesTimeline> {
  return parseSalesTimeline(
    await controlRead(
      periodPath(organisationId, "commerce/sales-timeline", window),
      signal,
    ),
  );
}

export async function readOrdersNeedingReview(
  organisationId: string,
  signal: AbortSignal,
): Promise<OrdersNeedingReview> {
  return parseOrdersNeedingReview(
    await controlRead(
      controlPath(organisationId, "commerce/needs-review"),
      signal,
    ),
  );
}

export async function readOrderPayments(
  organisationId: string,
  orderId: string,
  signal: AbortSignal,
): Promise<OrderPaymentsView> {
  return parseOrderPaymentsView(
    await controlRead(orderPath(organisationId, orderId, "payments"), signal),
  );
}

export async function readOrderPackingSlip(
  organisationId: string,
  orderId: string,
  signal: AbortSignal,
): Promise<OrderPackingSlip> {
  return parseOrderPackingSlip(
    await controlRead(
      orderPath(organisationId, orderId, "packing-slip"),
      signal,
    ),
  );
}

function orderPath(
  organisationId: string,
  orderId: string,
  read: "payments" | "packing-slip",
): string {
  return controlPath(
    organisationId,
    `commerce/orders/${encodeURIComponent(orderId)}/${read}`,
  );
}

export type CaptureResolutionRequest = Readonly<{
  paymentAttemptId: string;
  expectedRevision: number;
  resolution: "refunded" | "placed_by_hand";
  note: string | null;
}>;

export type ProviderRefundRecordRequest = Readonly<{
  orderId: string;
  expectedOrderRevision: number;
  amountMinor: number;
  providerRefundReference: string;
  reason: string;
}>;

export async function proposeCaptureResolution(
  organisationId: string,
  request: CaptureResolutionRequest,
  idempotencyKey: string,
): Promise<CommerceActionRecord> {
  return proposeOrdersAction(
    organisationId,
    { kind: "resolve_unplaced_capture", ...request },
    idempotencyKey,
  );
}

export async function proposeProviderRefundRecord(
  organisationId: string,
  request: ProviderRefundRecordRequest,
  idempotencyKey: string,
): Promise<CommerceActionRecord> {
  return proposeOrdersAction(
    organisationId,
    { kind: "record_provider_refund", ...request },
    idempotencyKey,
  );
}

async function proposeOrdersAction(
  organisationId: string,
  body: Readonly<Record<string, unknown>>,
  idempotencyKey: string,
): Promise<CommerceActionRecord> {
  return parseCommerceActionRecordResponse(
    await controlMutation(
      controlPath(organisationId, "commerce/actions"),
      "POST",
      body,
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}
