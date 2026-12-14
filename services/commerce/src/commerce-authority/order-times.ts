// How long the orders of a window took (spec section 14). An order keeps when
// it was placed (`placedAt`); an older order takes that time from its checkout.
// It scans the orders newest first (`scanNewestFirst`), so the read stays small
// however many orders the merchant has sold.
import { readerOrderChannel } from "@kiji-kinetics/commerce-contracts/records/order-channel";
import {
  parseFulfillment,
  parseOrder,
  commercePickupCode,
  type CommerceOrderTimeV1,
  type CommerceOrderTimesV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";

export type OrderTimesWindow = Readonly<{ start: string; end: string }>;

/** The orders that one read returns. */
const ORDER_LIMIT = 200;
/** The rows that one read looks at, the most recent first. */
const SCAN_LIMIT = 2_000;

type Order = ReturnType<typeof parseOrder>;
type Fulfillment = ReturnType<typeof parseFulfillment>;

/**
 * When the buyer placed the order `o` (a `commerce_order` row): its
 * `placedAt`; for an order stored before that field existed, the time that
 * its checkout was accepted, then the order's own time. The order times report
 * and the order list (`placed_at`) both read this one rule.
 */
export const ORDER_PLACED_AT_SQL = `COALESCE(
  json_extract(o.order_snapshot_json, '$.placedAt'),
  (SELECT json_extract(c.checkout_json, '$.lifecycle.acceptedAt')
     FROM buyer_checkout c
    WHERE c.merchant_id = o.merchant_id
      AND c.checkout_id = json_extract(o.order_snapshot_json, '$.origin.checkoutId')
      AND json_extract(c.checkout_json, '$.lifecycle.state') = 'accepted'),
  json_extract(o.order_snapshot_json, '$.occurredAt'))`;

export function readOrderTimes(
  database: CommerceDatabase,
  merchantId: string,
  merchantRevision: number,
  window: OrderTimesWindow,
  channels: boolean,
): CommerceOrderTimesV1 {
  const scan = scanNewestFirst<
    Readonly<{ orderJson: string; placedAt: string }>
  >(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: `o.order_snapshot_json AS orderJson, ${ORDER_PLACED_AT_SQL} AS placedAt`,
      merchantId,
    },
    { start: Date.parse(window.start), end: Date.parse(window.end) },
    (row) => Date.parse(row.placedAt),
    SCAN_LIMIT,
  );
  const orders = scan.rows
    .slice(0, ORDER_LIMIT)
    .map((row) =>
      orderTime(
        database,
        merchantId,
        parseOrder(JSON.parse(row.orderJson)),
        row.placedAt,
        channels,
      ),
    );
  return result(
    merchantId,
    merchantRevision,
    orders,
    scan.truncated || scan.rows.length > ORDER_LIMIT,
  );
}

function result(
  merchantId: string,
  merchantRevision: number,
  orders: readonly CommerceOrderTimeV1[],
  truncated: boolean,
): CommerceOrderTimesV1 {
  return {
    schemaVersion: "commerce.order-times.v1",
    merchantId,
    merchantRevision,
    truncated,
    orders,
  };
}

function orderTime(
  database: CommerceDatabase,
  merchantId: string,
  order: Order,
  placedAt: string,
  channels: boolean,
): CommerceOrderTimeV1 {
  const fulfillments = database
    .prepare(
      `SELECT fulfillment_snapshot_json AS fulfillmentJson FROM fulfillment
       WHERE merchant_id = ? AND order_id = ?`,
    )
    .all<Readonly<{ fulfillmentJson: string }>>(merchantId, order.id)
    .map((row) => parseFulfillment(JSON.parse(row.fulfillmentJson)));
  const expected = fulfillments
    .map((fulfillment) => fulfillment.expectedBy)
    .sort((first, second) => Date.parse(first) - Date.parse(second))[0];
  return {
    orderId: order.id,
    code: commercePickupCode(order.id),
    channel: readerOrderChannel(order.origin.kind, channels),
    amount: {
      amountMinor: order.totals.total.amountMinor,
      currency: order.totals.total.currency,
    },
    placedAt,
    expectedBy: expected ?? null,
    ...progress(order, fulfillments),
    lines: order.lineItems.map((line) => ({
      title: line.title,
      quantity: line.quantity.amount,
      ...orderLineVariant(line),
    })),
  };
}

/** How far the order has come: the last of its fulfillments decides. */
function progress(
  order: Order,
  fulfillments: readonly Fulfillment[],
): Pick<CommerceOrderTimeV1, "stage" | "stageAt"> {
  if (order.lifecycle.state === "cancelled")
    return { stage: "cancelled", stageAt: order.lifecycle.cancelledAt };
  let ready: string | null = null;
  let finished: string | null = null;
  for (const fulfillment of fulfillments) {
    const lifecycle = fulfillment.lifecycle;
    switch (lifecycle.state) {
      case "ready_for_pickup":
        ready = later(ready, lifecycle.readyAt);
        break;
      case "completed":
        finished = later(finished, lifecycle.completedAt);
        break;
      case "handed_to_carrier":
        finished = later(finished, lifecycle.handedOverAt);
        break;
      case "cancelled":
        break;
      default:
        return { stage: "preparing", stageAt: null };
    }
  }
  if (ready !== null) return { stage: "ready", stageAt: ready };
  if (finished !== null) return { stage: "finished", stageAt: finished };
  return { stage: "preparing", stageAt: null };
}

function later(first: string | null, second: string): string {
  return first === null || Date.parse(second) > Date.parse(first)
    ? second
    : first;
}

/**
 * The variant of an order line, as one optional field of a line in an answer:
 * an app shows the photo of that variant's product beside the line.
 */
export function orderLineVariant(line: Order["lineItems"][number]): {
  variantId?: string;
} {
  return "variantId" in line.source ? { variantId: line.source.variantId } : {};
}
