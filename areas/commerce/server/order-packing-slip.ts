// The packing slip of one order (Plan 190 phase 2): what goes into the box,
// and how the order reaches the buyer. The slip of a gift order has no price
// and no total, because the slip goes into the box (D12). The Portal prints
// what this read gives.
import {
  commercePickupCode,
  deliverySlotHours,
  type CommerceAdminClient,
  type CommerceOrderRecordV1,
} from "@kiji-kinetics/commerce-client";
import type { OrderPackingSlip } from "@kiji-kinetics/control-api";
import type { Result } from "@kiji-kinetics/kernel/result";
import { presentOrderGift } from "@kiji-kinetics/area-commerce-contract/server/order-gift";
import { orderLineSummary } from "@kiji-kinetics/area-commerce-contract/server/order-lines";
import { readOrderRecord, type OrderReadError } from "./order-review";

export async function readOrderPackingSlip(
  client: CommerceAdminClient,
  merchantId: string,
  orderId: string,
): Promise<Result<OrderPackingSlip, OrderReadError>> {
  const record = await readOrderRecord(client, merchantId, orderId);
  if (!record.ok) return record;
  const { order } = record.value;
  const handover = slipHandover(record.value);
  const gift =
    order.orderDetails?.gift === undefined
      ? null
      : presentOrderGift(order.orderDetails.gift, handover?.kind ?? "pickup");
  const { totals } = order;
  return {
    ok: true,
    value: {
      orderId: order.id,
      shopName: await shopName(client, merchantId, order),
      placedAt: order.placedAt ?? null,
      handover,
      lines: order.lineItems.map((line) => ({
        ...orderLineSummary(line),
        price:
          gift === null
            ? { unit: line.unitPrice, total: line.lineTotal }
            : null,
      })),
      totals:
        gift === null
          ? {
              subtotal: totals.subtotal,
              discount: totals.discount,
              shipping: totals.shipping,
              tax: totals.tax,
              total: totals.total,
              taxIncluded: totals.taxIncluded === true,
            }
          : null,
      gift,
    },
  };
}

/** The parcel or the pickup of the order: the first that it has. */
function slipHandover(
  record: CommerceOrderRecordV1,
): OrderPackingSlip["handover"] {
  for (const fulfillment of record.fulfillments) {
    if (fulfillment.kind === "pickup")
      return {
        kind: "pickup",
        at: fulfillment.expectedBy,
        code: commercePickupCode(record.order.id),
      };
    if (fulfillment.kind !== "shipping") continue;
    const plan =
      fulfillment.binding.kind === "first_party_checkout"
        ? fulfillment.binding.acceptedShippingQuote.deliveryPlan
        : undefined;
    return {
      kind: "shipping",
      shipOn: plan?.shipOn ?? null,
      date: plan?.date ?? null,
      slot:
        plan === undefined || plan.slot === null
          ? null
          : deliverySlotHours(plan.slot),
    };
  }
  return null;
}

/** The shop name of the storefront that took an online order. */
async function shopName(
  client: CommerceAdminClient,
  merchantId: string,
  order: CommerceOrderRecordV1["order"],
): Promise<string | null> {
  if (order.origin.kind !== "online") return null;
  const name = await client.readStorefrontShopName(
    merchantId,
    order.origin.storefrontId,
  );
  return name.ok ? name.value.name : null;
}
