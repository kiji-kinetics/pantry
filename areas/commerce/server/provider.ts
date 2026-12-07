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

type CommerceCancellationAuthorityError =
  | Readonly<{ code: "commerce_unavailable"; cause: CommerceClientError }>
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
  if (
    order.lifecycle.state !== "fulfillment_pending" ||
    !timestampAtOrBefore(order.lifecycle.since, input.requestedAt)
  ) {
    return cancellationAuthorityIncomplete("order.lifecycle");
  }
  if (
    order.origin.kind !== "online" ||
    order.origin.configuration.kind !== "checkout_profile"
  ) {
    return cancellationAuthorityIncomplete("order.origin");
  }
  if (order.adjustments.length !== 0) {
    return cancellationAuthorityIncomplete("order.adjustments");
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

  const payment = uniqueCapturedPaymentForOrder(
    snapshot.value.resources.payments,
    order.id,
  );
  if (payment === undefined) return cancellationAuthorityIncomplete("payment");
  if (
    payment.lifecycle.state !== "captured" ||
    !timestampAtOrBefore(payment.occurredAt, input.requestedAt) ||
    !timestampAtOrBefore(payment.lifecycle.capturedAt, input.requestedAt)
  ) {
    return cancellationAuthorityIncomplete("payment.timestamp");
  }
  if (
    !isPositiveMoney(payment.amount) ||
    payment.amount.amountMinor !== order.totals.total.amountMinor ||
    payment.amount.currency !== order.totals.total.currency
  ) {
    return cancellationAuthorityIncomplete("payment.amount");
  }

  const fulfillment = uniqueRequestedFulfillmentForOrder(
    snapshot.value.resources.fulfillments,
    order.id,
  );
  if (fulfillment === undefined)
    return cancellationAuthorityIncomplete("fulfillment");
  if (
    (fulfillment.kind !== "pickup" && fulfillment.kind !== "shipping") ||
    fulfillment.lifecycle.state !== "requested" ||
    !timestampAtOrBefore(fulfillment.occurredAt, input.requestedAt) ||
    !timestampAtOrBefore(fulfillment.lifecycle.requestedAt, input.requestedAt)
  ) {
    return cancellationAuthorityIncomplete("fulfillment.timestamp");
  }
  if (!exactCancellationFulfillmentLines(order, fulfillment)) {
    return cancellationAuthorityIncomplete("fulfillment.lineItems");
  }

  const profileResult = await input.client.readCheckoutProfile(
    input.merchantId,
    order.origin.configuration.checkoutProfile.checkoutProfileId,
    order.origin.configuration.checkoutProfile.revision,
  );
  if (!profileResult.ok) return commerceUnavailable(profileResult.error);
  const profile = profileResult.value;
  if (
    profile.checkoutProfileId !==
      order.origin.configuration.checkoutProfile.checkoutProfileId ||
    profile.revision !== order.origin.configuration.checkoutProfile.revision ||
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
      merchantRevision: snapshot.value.merchantRevision,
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

type CancellationFulfillment = Variant<
  CommerceFulfillmentV1,
  "pickup" | "shipping"
> &
  Readonly<{
    lifecycle: Readonly<{ state: "requested"; requestedAt: string }>;
  }>;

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

function uniqueCapturedPaymentForOrder(
  payments: readonly CommercePaymentV1[],
  orderId: string,
): CommercePaymentV1 | undefined {
  let match: CommercePaymentV1 | undefined;
  for (const payment of payments) {
    if (payment.orderId !== orderId || payment.lifecycle.state !== "captured")
      continue;
    if (match !== undefined) return undefined;
    match = payment;
  }
  return match;
}

function uniqueRequestedFulfillmentForOrder(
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
    (fulfillment.kind === "pickup" || fulfillment.kind === "shipping") &&
    fulfillment.lifecycle.state === "requested"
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
