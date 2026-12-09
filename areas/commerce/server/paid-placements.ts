import type { ConnectorDelivery } from "@kiji-kinetics/contracts";
import type {
  CommerceDeliveryV1,
  CommerceFulfillmentV1,
  CommerceOrderV1,
  CommercePaymentV1,
  CommerceShipmentV1,
} from "@kiji-kinetics/commerce-client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";

import type { ChannelId, WorkspaceId } from "@kiji-kinetics/kernel/ids";

/**
 * One online order that a feed delivery placed and paid in one commit, as the
 * engine's order event carries it (Refactor 19 step 4). The ids are Pantry's
 * canonical ids, so a receipt keeps the identity that it had before.
 */
type PaidPlacement = Readonly<{
  orderId: string;
  paymentId: string;
  order: CommerceOrderV1;
  fulfillment: CommerceFulfillmentV1;
}>;

/**
 * The Slack receipt of one paid placement. Its identity comes from the feed
 * delivery and the order, so a replayed delivery gives the same receipt and
 * the Connector posts it once.
 */
export function paidPlacementConnectorDelivery(
  input: Readonly<{
    destination: Readonly<{ workspaceId: WorkspaceId; channelId: ChannelId }>;
    placement: PaidPlacement;
    providerDeliveryId: string;
    addressedAt: number;
  }>,
): ConnectorDelivery {
  const identity = `${input.providerDeliveryId}:${input.placement.orderId}`;
  return {
    deliveryId: `commerce_paid_placement_${identity}`,
    bindingId: `commerce_paid_placement_binding_${identity}`,
    address: {
      kind: "slack_channel",
      workspaceId: input.destination.workspaceId,
      channelId: input.destination.channelId,
    },
    caseId: `commerce_paid_placement_case_${identity}`,
    caseRevision: 1,
    content: { kind: "text", text: paidPlacementReceiptText(input.placement) },
    idempotencyKey: `commerce_paid_placement:${identity}`,
    addressedAt: input.addressedAt,
  };
}

export function paidPlacements(
  delivery: CommerceDeliveryV1,
  merchantId: string,
): readonly PaidPlacement[] {
  const orders: CommerceOrderV1[] = [];
  const payments: CommercePaymentV1[] = [];
  const fulfillments: CommerceFulfillmentV1[] = [];
  const shipments: CommerceShipmentV1[] = [];
  for (const observation of delivery.observations) {
    switch (observation.kind) {
      case "commerce_order":
        orders.push(observation.resource);
        break;
      case "payment":
        payments.push(observation.resource);
        break;
      case "fulfillment":
        fulfillments.push(observation.resource);
        break;
      case "shipment":
        shipments.push(observation.resource);
        break;
      default:
        return [];
    }
  }
  const [order] = orders;
  const [payment] = payments;
  const [fulfillment] = fulfillments;
  const [shipment] = shipments;
  if (
    orders.length !== 1 ||
    payments.length !== 1 ||
    fulfillments.length !== 1 ||
    shipments.length > 1 ||
    order === undefined ||
    payment === undefined ||
    fulfillment === undefined ||
    order.revision !== 1 ||
    order.origin.kind !== "online" ||
    order.origin.configuration.kind !== "checkout_profile" ||
    order.lifecycle.state !== "fulfillment_pending" ||
    payment.revision !== 1 ||
    payment.orderId !== order.id ||
    payment.lifecycle.state !== "captured" ||
    fulfillment.revision !== 1 ||
    fulfillment.orderId !== order.id ||
    fulfillment.lifecycle.state !== "requested" ||
    (shipment !== undefined &&
      (shipment.revision !== 1 ||
        shipment.orderId !== order.id ||
        shipment.fulfillmentId !== fulfillment.id))
  )
    return [];
  return [
    {
      orderId: commerceCanonicalResourceId(merchantId, order.id),
      paymentId: commerceCanonicalResourceId(merchantId, payment.id),
      order,
      fulfillment,
    },
  ];
}

function paidPlacementReceiptText(placement: PaidPlacement): string {
  const lines = placement.order.lineItems.map(formatReceiptLine).join(", ");
  return `Payment captured (${placement.paymentId}) for order ${placement.orderId}. Total ${formatMoney(placement.order.totals.total)}. Line items: ${lines}. Fulfillment ${placement.fulfillment.kind}, expected by ${placement.fulfillment.expectedBy}.`;
}

function formatReceiptLine(
  lineItem: CommerceOrderV1["lineItems"][number],
): string {
  return `${lineItem.title} (${lineItem.sku}) x ${formatQuantity(lineItem.quantity)}`;
}

function formatMoney(
  money: Readonly<{ amountMinor: number; currency: string }>,
): string {
  const formatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: money.currency,
    currencyDisplay: "code",
  });
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(money.amountMinor / 10 ** fractionDigits);
}

function formatQuantity(
  quantity: Readonly<{ amount: number; scale: number; unit: string }>,
): string {
  if (quantity.scale === 0) return `${quantity.amount} ${quantity.unit}`;
  const digits = String(quantity.amount).padStart(quantity.scale + 1, "0");
  const splitAt = digits.length - quantity.scale;
  return `${digits.slice(0, splitAt)}.${digits.slice(splitAt)} ${quantity.unit}`;
}
