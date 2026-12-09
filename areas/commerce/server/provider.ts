import type { CommerceCancellationAuthority } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  CommerceAdminClient,
  commerceReceivedDeliverySignaturePayload,
  type CommerceClientError,
  type CommerceDeliveryV1,
  type CommerceReceivedDeliveryV1,
  type CommerceAggregateObservationV1,
  type CommerceObservationV1,
  type CommerceEntityPlaneObservationV1,
  type CommerceOrderV1,
  type CommercePaymentV1,
  type CommerceFulfillmentV1,
} from "@kiji-kinetics/commerce-client";
import type { Variant } from "@kiji-kinetics/type-utils";
import { decodeBase64Url, isPositiveInteger } from "@kiji-kinetics/std";
import {
  readCommittedCommand,
  type CommerceMutationReceiptReconciliation,
} from "./engine-receipt";

export interface CommerceDeliveryVerifier {
  verify(
    input: Readonly<{
      keyId: string;
      algorithm: "ed25519";
      payload: Uint8Array;
      signature: string;
    }>,
  ): Promise<boolean>;
}

type CommerceEntityPlaneAdmission = Readonly<{
  deliveryId: string;
  organisationId: string;
  merchantId: string;
  merchantRevision: number;
  observedAt: string;
  observations: readonly CommerceEntityPlaneObservationV1[];
}>;

type VerifiedCommerceDeliveryResult =
  | Readonly<{
      ok: true;
      kind: "aggregate";
      observations: readonly CommerceAggregateObservationV1[];
    }>
  | Readonly<{
      ok: true;
      kind: "entity_plane";
      admission: CommerceEntityPlaneAdmission;
    }>
  | Readonly<{
      ok: false;
      error:
        | "commerce_delivery_signature_invalid"
        | "commerce_delivery_merchant_mismatch"
        | "commerce_delivery_mixed_observation_categories";
    }>;

/**
 * Why an order cannot be cancelled, in a state that a person can act on:
 * it was handed over, it is cancelled already, or a refund of it is not
 * complete (a part refund, or a refund that waits for the provider).
 */
export type CommerceCancellationRefusal =
  "handed_over" | "cancelled" | "refund_incomplete" | "prepared";

/** The control API's code of a refusal, which the Portal turns into text. */
export function commerceCancellationRefusalCode(
  reason: CommerceCancellationRefusal,
):
  | "commerce_action_order_handed_over"
  | "commerce_action_order_cancelled"
  | "commerce_action_order_refund_incomplete"
  | "commerce_action_order_has_prepared_lines" {
  switch (reason) {
    case "prepared":
      return "commerce_action_order_has_prepared_lines";
    case "handed_over":
      return "commerce_action_order_handed_over";
    case "cancelled":
      return "commerce_action_order_cancelled";
    case "refund_incomplete":
      return "commerce_action_order_refund_incomplete";
  }
}

type CommerceCancellationAuthorityError =
  | Readonly<{ code: "commerce_unavailable"; cause: CommerceClientError }>
  | Readonly<{
      code: "commerce_cancellation_refused";
      reason: CommerceCancellationRefusal;
    }>
  | Readonly<{
      code: "commerce_cancellation_authority_incomplete";
      field: string;
    }>;

type CommerceCancellationAuthorityResult = Result<
  CommerceCancellationAuthority,
  CommerceCancellationAuthorityError
>;

/**
 * Checks one engine feed delivery before Pantry reads it: its merchant, its
 * signature and one category of observations. An aggregate delivery gives
 * its engine records as they are; an entity plane delivery gives its typed
 * admission.
 */
export async function verifyCommerceEngineDelivery(
  input: Readonly<{
    delivery: CommerceDeliveryV1 | CommerceReceivedDeliveryV1;
    organisationId: string;
    merchantId: string;
    verifier: CommerceDeliveryVerifier;
  }>,
): Promise<VerifiedCommerceDeliveryResult> {
  if (input.delivery.merchantId !== input.merchantId) {
    return { ok: false, error: "commerce_delivery_merchant_mismatch" };
  }
  if (
    !(await input.verifier.verify({
      keyId: input.delivery.signer.keyId,
      algorithm: input.delivery.signer.algorithm,
      payload: commerceReceivedDeliverySignaturePayload(input.delivery),
      signature: input.delivery.signer.signature,
    }))
  ) {
    return { ok: false, error: "commerce_delivery_signature_invalid" };
  }
  const entityPlaneObservations = readEntityPlaneObservations(
    input.delivery.observations,
  );
  if (entityPlaneObservations !== null) {
    return {
      ok: true,
      kind: "entity_plane",
      admission: {
        deliveryId: input.delivery.deliveryId,
        organisationId: input.organisationId,
        merchantId: input.delivery.merchantId,
        merchantRevision: input.delivery.merchantRevision,
        observedAt: input.delivery.observedAt,
        observations: entityPlaneObservations,
      },
    };
  }
  const observations = readAggregateObservations(input.delivery.observations);
  return observations === null
    ? { ok: false, error: "commerce_delivery_mixed_observation_categories" }
    : { ok: true, kind: "aggregate", observations };
}

export function createCommerceEd25519Verifier(
  input: Readonly<{
    expectedKeyId: string;
    publicKey: Uint8Array;
  }>,
): CommerceDeliveryVerifier {
  return {
    async verify(candidate): Promise<boolean> {
      if (
        candidate.keyId !== input.expectedKeyId ||
        candidate.algorithm !== "ed25519"
      )
        return false;
      const signature = decodeBase64Url(candidate.signature);
      if (signature === null) return false;
      try {
        const key = await crypto.subtle.importKey(
          "raw",
          input.publicKey,
          "Ed25519",
          false,
          ["verify"],
        );
        return crypto.subtle.verify(
          "Ed25519",
          key,
          signature,
          candidate.payload,
        );
      } catch {
        return false;
      }
    },
  };
}

export async function resolveCommerceCancellationAuthority(
  input: Readonly<{
    client: CommerceAdminClient;
    organisationId: string;
    merchantId: string;
    orderId: string;
    orderRevision: number;
    requestedAt: string;
  }>,
): Promise<CommerceCancellationAuthorityResult> {
  if (!isPositiveInteger(input.orderRevision)) {
    return cancellationAuthorityIncomplete("orderRevision");
  }
  if (!timestampAtOrBefore(input.requestedAt, input.requestedAt)) {
    return cancellationAuthorityIncomplete("requestedAt");
  }

  const snapshot = await input.client.readSnapshot(input.merchantId);
  if (!snapshot.ok) return commerceUnavailable(snapshot.error);
  if (snapshot.value.merchantId !== input.merchantId) {
    return cancellationAuthorityIncomplete("snapshot.merchantId");
  }
  if (!isPositiveInteger(snapshot.value.merchantRevision)) {
    return cancellationAuthorityIncomplete("snapshot.merchantRevision");
  }

  const order = uniqueOrderById(snapshot.value.resources.orders, input.orderId);
  if (order === undefined) return cancellationAuthorityIncomplete("order");
  if (order.revision !== input.orderRevision) {
    return cancellationAuthorityIncomplete("order.revision");
  }
  if (!timestampAtOrBefore(order.occurredAt, input.requestedAt)) {
    return cancellationAuthorityIncomplete("order.occurredAt");
  }
  switch (order.lifecycle.state) {
    case "fulfilled":
    case "partially_fulfilled":
      return cancellationRefused("handed_over");
    case "cancelled":
      return cancellationRefused("cancelled");
    case "fulfillment_pending":
      if (timestampAtOrBefore(order.lifecycle.since, input.requestedAt)) break;
      return cancellationAuthorityIncomplete("order.lifecycle");
    default:
      return cancellationAuthorityIncomplete("order.lifecycle");
  }
  if (!cancellationOrderLinesAreValid(order)) {
    return cancellationAuthorityIncomplete("order.lineItems");
  }
  if (!isPositiveMoney(order.totals.total)) {
    return cancellationAuthorityIncomplete("order.totals");
  }
  if (!supportedCancellationTotals(order)) {
    return cancellationAuthorityIncomplete("order.totals");
  }

  const fulfillment = uniqueOpenFulfillmentForOrder(
    snapshot.value.resources.fulfillments,
    order.id,
  );
  if (fulfillment === undefined)
    return cancellationAuthorityIncomplete("fulfillment");
  if (
    !timestampAtOrBefore(fulfillment.occurredAt, input.requestedAt) ||
    !timestampAtOrBefore(openFulfillmentSince(fulfillment), input.requestedAt)
  ) {
    return cancellationAuthorityIncomplete("fulfillment.timestamp");
  }
  if (!exactCancellationFulfillmentLines(order, fulfillment)) {
    return cancellationAuthorityIncomplete("fulfillment.lineItems");
  }
  const records = {
    merchantRevision: snapshot.value.merchantRevision,
    order,
    fulfillment,
    payments: snapshot.value.resources.payments.filter(
      (payment) => payment.orderId === order.id,
    ),
  };
  if (order.origin.kind === "point_of_sale")
    return counterSaleCancellationAuthority(
      input,
      records,
      order.origin.checkoutId,
    );
  if (
    order.origin.kind !== "online" ||
    order.origin.configuration.kind !== "checkout_profile"
  ) {
    return cancellationAuthorityIncomplete("order.origin");
  }
  return onlineCancellationAuthority(
    input,
    records,
    order.origin.configuration.checkoutProfile,
  );
}

type CancellationAuthorityInput = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
  requestedAt: string;
}>;

type CancellationRecords = Readonly<{
  merchantRevision: number;
  order: CommerceOrderV1;
  fulfillment: CancellationFulfillment;
  payments: readonly CommercePaymentV1[];
}>;

/** An online order: no refund yet, and one captured payment of its total. */
async function onlineCancellationAuthority(
  input: CancellationAuthorityInput,
  records: CancellationRecords,
  checkoutProfile: Readonly<{ checkoutProfileId: string; revision: number }>,
): Promise<CommerceCancellationAuthorityResult> {
  const { order, fulfillment } = records;
  if (order.adjustments.length !== 0) {
    return cancellationAuthorityIncomplete("order.adjustments");
  }
  const made = await preparationEnded(input, order.id);
  if (made !== null) return made;
  const payment = uniqueCapturedPayment(records.payments);
  if (payment === undefined) return cancellationAuthorityIncomplete("payment");
  const paymentError = capturedPaymentError(order, payment, input.requestedAt);
  if (paymentError !== undefined)
    return cancellationAuthorityIncomplete(paymentError);

  const profileResult = await input.client.readCheckoutProfile(
    input.merchantId,
    checkoutProfile.checkoutProfileId,
    checkoutProfile.revision,
  );
  if (!profileResult.ok) return commerceUnavailable(profileResult.error);
  const profile = profileResult.value;
  if (
    profile.checkoutProfileId !== checkoutProfile.checkoutProfileId ||
    profile.revision !== checkoutProfile.revision ||
    profile.merchantId !== input.merchantId
  ) {
    return cancellationAuthorityIncomplete("checkoutProfile");
  }
  switch (profile.lifecycle.state) {
    case "draft":
      return cancellationAuthorityIncomplete("checkoutProfile");
    case "published":
      if (
        !timestampAtOrBefore(profile.lifecycle.publishedAt, input.requestedAt)
      ) {
        return cancellationAuthorityIncomplete("checkoutProfile");
      }
      break;
    case "retired":
      if (
        !timestampAtOrBefore(
          profile.lifecycle.publishedAt,
          input.requestedAt,
        ) ||
        !timestampAtOrBefore(profile.lifecycle.retiredAt, input.requestedAt)
      ) {
        return cancellationAuthorityIncomplete("checkoutProfile");
      }
      break;
  }

  return {
    ok: true,
    value: {
      kind: "commerce_full_refund",
      merchantRevision: records.merchantRevision,
      paymentId: payment.id,
      paymentRevision: payment.revision,
      fulfillmentId: fulfillment.id,
      fulfillmentRevision: fulfillment.revision,
      checkoutProfileId: profile.checkoutProfileId,
      checkoutProfileRevision: profile.revision,
      refundPolicyId: profile.configuration.afterSalePolicy.refundPolicyId,
      refundAmountMinor: order.totals.total.amountMinor,
      refundCurrency: order.totals.total.currency,
    },
  };
}

/**
 * A counter sale (Plan 90 Phase 6): one payment of the sale's total. A paid
 * sale gets all of its money back, in the way of its tender. A sale that is
 * refunded in full gets none: the cancellation only closes its pickup. A
 * sale between the two is refused until its refund is complete.
 */
async function counterSaleCancellationAuthority(
  input: CancellationAuthorityInput,
  records: CancellationRecords,
  checkoutId: string,
): Promise<CommerceCancellationAuthorityResult> {
  const { order, fulfillment } = records;
  const [payment, ...others] = records.payments;
  if (payment === undefined || others.length !== 0)
    return cancellationAuthorityIncomplete("payment");
  if (order.adjustments.some((adjustment) => adjustment.status === "pending"))
    return cancellationRefused("refund_incomplete");
  const base = {
    kind: "commerce_counter_sale",
    merchantRevision: records.merchantRevision,
    paymentId: payment.id,
    paymentRevision: payment.revision,
    fulfillmentId: fulfillment.id,
    fulfillmentRevision: fulfillment.revision,
    refundCurrency: order.totals.total.currency,
  } as const;
  switch (payment.lifecycle.state) {
    case "refunded": {
      if (
        payment.lifecycle.refundedAmount.amountMinor !==
          payment.amount.amountMinor ||
        payment.amount.amountMinor !== order.totals.total.amountMinor ||
        payment.amount.currency !== order.totals.total.currency
      )
        return cancellationAuthorityIncomplete("payment.amount");
      return {
        ok: true,
        value: { ...base, refundWay: "none", refundAmountMinor: 0 },
      };
    }
    case "partially_refunded":
      return cancellationRefused("refund_incomplete");
    case "captured":
      break;
    default:
      return cancellationAuthorityIncomplete("payment");
  }
  const paymentError = capturedPaymentError(order, payment, input.requestedAt);
  if (paymentError !== undefined)
    return cancellationAuthorityIncomplete(paymentError);
  const made = await preparationEnded(input, order.id);
  if (made !== null) return made;
  // The tender decides the way back: the cash of a cash sale, the provider,
  // or cash for a capture that the provider cannot refund.
  const sale = await input.client.readCounterSale(input.merchantId, checkoutId);
  if (!sale.ok) return commerceUnavailable(sale.error);
  const capture = sale.value.paymentAttempt?.lifecycle;
  const refundWay =
    sale.value.manualTender?.method === "cash"
      ? "cash"
      : capture?.state !== "captured"
        ? undefined
        : capture.providerRefundable === false
          ? "manual_cash"
          : "provider";
  if (refundWay === undefined)
    return cancellationAuthorityIncomplete("payment.tender");
  return {
    ok: true,
    value: {
      ...base,
      refundWay,
      refundAmountMinor: order.totals.total.amountMinor,
    },
  };
}

/**
 * The refusal of a paid order whose made-to-order item staff already made:
 * the engine refuses its cancellation at the run, because the stock was
 * used, so the proposal stops here and asks for no approval. Null when no
 * ticket of the order is completed. A shipping order has no queue entry.
 */
async function preparationEnded(
  input: CancellationAuthorityInput,
  orderId: string,
): Promise<CommerceCancellationAuthorityResult | null> {
  const queue = await input.client.readPickupQueue(input.merchantId);
  if (!queue.ok) return commerceUnavailable(queue.error);
  return queue.value.entries.some(
    (entry) =>
      entry.orderId === orderId && entry.preparation.state === "completed",
  )
    ? cancellationRefused("prepared")
    : null;
}

/** Why a captured payment is not the whole, timely payment of the order. */
function capturedPaymentError(
  order: CommerceOrderV1,
  payment: CommercePaymentV1,
  requestedAt: string,
): string | undefined {
  if (
    payment.lifecycle.state !== "captured" ||
    !timestampAtOrBefore(payment.occurredAt, requestedAt) ||
    !timestampAtOrBefore(payment.lifecycle.capturedAt, requestedAt)
  ) {
    return "payment.timestamp";
  }
  return !isPositiveMoney(payment.amount) ||
    payment.amount.amountMinor !== order.totals.total.amountMinor ||
    payment.amount.currency !== order.totals.total.currency
    ? "payment.amount"
    : undefined;
}

/**
 * A fulfillment that is not handed over: requested, or a pickup that is
 * ready and waits for its customer.
 */
type CancellationFulfillment = Variant<
  CommerceFulfillmentV1,
  "pickup" | "shipping"
> &
  Readonly<{
    lifecycle:
      | Readonly<{ state: "requested"; requestedAt: string }>
      | Readonly<{ state: "ready_for_pickup"; readyAt: string }>;
  }>;

function openFulfillmentSince(fulfillment: CancellationFulfillment): string {
  return fulfillment.lifecycle.state === "requested"
    ? fulfillment.lifecycle.requestedAt
    : fulfillment.lifecycle.readyAt;
}

function uniqueOrderById(
  orders: readonly CommerceOrderV1[],
  orderId: string,
): CommerceOrderV1 | undefined {
  let match: CommerceOrderV1 | undefined;
  for (const order of orders) {
    if (order.id !== orderId) continue;
    if (match !== undefined) return undefined;
    match = order;
  }
  return match;
}

function uniqueCapturedPayment(
  payments: readonly CommercePaymentV1[],
): CommercePaymentV1 | undefined {
  let match: CommercePaymentV1 | undefined;
  for (const payment of payments) {
    if (payment.lifecycle.state !== "captured") continue;
    if (match !== undefined) return undefined;
    match = payment;
  }
  return match;
}

function uniqueOpenFulfillmentForOrder(
  fulfillments: readonly CommerceFulfillmentV1[],
  orderId: string,
): CancellationFulfillment | undefined {
  let match: CancellationFulfillment | undefined;
  for (const fulfillment of fulfillments) {
    if (
      fulfillment.orderId !== orderId ||
      !isCancellationFulfillment(fulfillment)
    )
      continue;
    if (match !== undefined) return undefined;
    match = fulfillment;
  }
  return match;
}

function isCancellationFulfillment(
  fulfillment: CommerceFulfillmentV1,
): fulfillment is CancellationFulfillment {
  return (
    ((fulfillment.kind === "pickup" || fulfillment.kind === "shipping") &&
      fulfillment.lifecycle.state === "requested") ||
    (fulfillment.kind === "pickup" &&
      fulfillment.lifecycle.state === "ready_for_pickup")
  );
}

function cancellationOrderLinesAreValid(order: CommerceOrderV1): boolean {
  if (order.lineItems.length === 0) return false;
  const lineIds = new Set<string>();
  for (const line of order.lineItems) {
    if (
      lineIds.has(line.id) ||
      (line.source.kind !== "catalog" && line.source.kind !== "food_service") ||
      line.fulfilledQuantity.amount !== 0 ||
      line.fulfilledQuantity.scale !== line.quantity.scale ||
      line.fulfilledQuantity.unit !== line.quantity.unit
    ) {
      return false;
    }
    lineIds.add(line.id);
  }
  return true;
}

function exactCancellationFulfillmentLines(
  order: CommerceOrderV1,
  fulfillment: CancellationFulfillment,
): boolean {
  if (fulfillment.lineItems.length !== order.lineItems.length) return false;
  for (const orderLine of order.lineItems) {
    let matches = 0;
    for (const fulfillmentLine of fulfillment.lineItems) {
      if (
        fulfillmentLine.lineItemId === orderLine.id &&
        orderLine.quantity.scale === 0 &&
        orderLine.quantity.unit === "each" &&
        fulfillmentLine.quantity === orderLine.quantity.amount
      ) {
        matches += 1;
      }
    }
    if (matches !== 1) return false;
  }
  return true;
}

function supportedCancellationTotals(order: CommerceOrderV1): boolean {
  const currency = order.totals.total.currency;
  const totals = [
    order.totals.subtotal,
    order.totals.discount,
    order.totals.tax,
    order.totals.duty,
    order.totals.shipping,
    order.totals.serviceFee,
    order.totals.tip,
    order.totals.rounding,
    order.totals.total,
  ];
  if (
    totals.some((money) => money.currency !== currency) ||
    order.totals.total.amountMinor <= 0 ||
    order.totals.discount.amountMinor !== 0 ||
    order.totals.serviceFee.amountMinor !== 0 ||
    order.totals.tip.amountMinor !== 0 ||
    order.totals.rounding.amountMinor !== 0
  ) {
    return false;
  }

  let lineTotal = 0;
  let taxTotal = 0;
  for (const line of order.lineItems) {
    if (line.lineTotal.currency !== currency || line.tax.currency !== currency)
      return false;
    const nextLineTotal = safeMoneySum(lineTotal, line.lineTotal.amountMinor);
    const nextTaxTotal = safeMoneySum(taxTotal, line.tax.amountMinor);
    if (nextLineTotal === null || nextTaxTotal === null) return false;
    lineTotal = nextLineTotal;
    taxTotal = nextTaxTotal;
  }
  const dutyAndShipping = safeMoneySum(
    order.totals.duty.amountMinor,
    order.totals.shipping.amountMinor,
  );
  if (dutyAndShipping === null) return false;
  // Included tax is a part of the line totals, not an amount on top.
  const lineAndTax =
    order.totals.taxIncluded === true
      ? lineTotal
      : safeMoneySum(lineTotal, taxTotal);
  if (lineAndTax === null) return false;
  const allocatedTotal = safeMoneySum(lineAndTax, dutyAndShipping);
  return (
    allocatedTotal !== null &&
    lineTotal === order.totals.subtotal.amountMinor &&
    taxTotal === order.totals.tax.amountMinor &&
    allocatedTotal === order.totals.total.amountMinor
  );
}

function safeMoneySum(left: number, right: number): number | null {
  const sum = left + right;
  return Number.isSafeInteger(sum) ? sum : null;
}

function isPositiveMoney(
  money: Readonly<{ amountMinor: number; currency: string }>,
): boolean {
  return isPositiveInteger(money.amountMinor);
}

function timestampAtOrBefore(left: string, right: string): boolean {
  return left.endsWith("Z") && Date.parse(left) <= Date.parse(right);
}

function commerceUnavailable<T>(
  cause: CommerceClientError,
): Result<T, CommerceCancellationAuthorityError> {
  return { ok: false, error: { code: "commerce_unavailable", cause } };
}

function cancellationRefused<T>(
  reason: CommerceCancellationRefusal,
): Result<T, CommerceCancellationAuthorityError> {
  return {
    ok: false,
    error: { code: "commerce_cancellation_refused", reason },
  };
}

function cancellationAuthorityIncomplete<T>(
  field: string,
): Result<T, CommerceCancellationAuthorityError> {
  return {
    ok: false,
    error: { code: "commerce_cancellation_authority_incomplete", field },
  };
}

/** Whether the refund of one approved action committed under its key. */
export function reconcileCommerceOrderRefund(
  input: Readonly<{
    client: CommerceAdminClient;
    merchantId: string;
    idempotencyKey: string;
    refundAttemptId: string;
  }>,
): Promise<CommerceMutationReceiptReconciliation> {
  return readCommittedCommand(input.client, {
    merchantId: input.merchantId,
    idempotencyKey: input.idempotencyKey,
    commandKind: null,
    resource: { kind: "refund_attempt", id: input.refundAttemptId },
  });
}

/** Whether the publication of one approved menu committed under its key. */
export function reconcileCommerceCafeMenuPublication(
  input: Readonly<{
    client: CommerceAdminClient;
    merchantId: string;
    idempotencyKey: string;
    menuId: string;
  }>,
): Promise<CommerceMutationReceiptReconciliation> {
  return readCommittedCommand(input.client, {
    merchantId: input.merchantId,
    idempotencyKey: input.idempotencyKey,
    commandKind: "publish_menu",
    resource: { kind: "menu", id: input.menuId },
  });
}

/** Whether one approved offer update (a menu price) committed under its key. */
export function reconcileCommerceOfferUpdate(
  input: Readonly<{
    client: CommerceAdminClient;
    merchantId: string;
    idempotencyKey: string;
    offerId: string;
  }>,
): Promise<CommerceMutationReceiptReconciliation> {
  return readCommittedCommand(input.client, {
    merchantId: input.merchantId,
    idempotencyKey: input.idempotencyKey,
    commandKind: "update_offer",
    resource: { kind: "offer", id: input.offerId },
  });
}

function readEntityPlaneObservations(
  observations: readonly CommerceObservationV1[],
): readonly CommerceEntityPlaneObservationV1[] | null {
  const entityPlaneObservations: CommerceEntityPlaneObservationV1[] = [];
  for (const observation of observations) {
    switch (observation.kind) {
      case "system_entity_changed":
      case "custom_entity_changed":
      case "relationship_changed":
      case "commerce_list_entry_changed":
        entityPlaneObservations.push(observation);
        break;
      default:
        return null;
    }
  }
  return entityPlaneObservations.length === 0 ? null : entityPlaneObservations;
}

function readAggregateObservations(
  observations: readonly CommerceObservationV1[],
): readonly CommerceAggregateObservationV1[] | null {
  const aggregateObservations: CommerceAggregateObservationV1[] = [];
  for (const observation of observations) {
    switch (observation.kind) {
      case "system_entity_changed":
      case "custom_entity_changed":
      case "relationship_changed":
      case "commerce_list_entry_changed":
        return null;
      default:
        aggregateObservations.push(observation);
    }
  }
  return aggregateObservations;
}
