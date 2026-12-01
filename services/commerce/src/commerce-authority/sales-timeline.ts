// The sales of a window as totals for each half hour (spec section 14). The
// read takes five values of each order and no fulfillment, so a window of weeks
// stays small. Rows come newest first by insertion, as in the order times, so
// the scan stops at the first order that is older than the window.
import type {
  CommerceSalesBucketV1,
  CommerceSalesTimelineV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import { ORDER_PLACED_AT_SQL, type OrderTimesWindow } from "./order-times.ts";

/** The rows that one read looks at, the most recent first. */
const SCAN_LIMIT = 20_000;
const BUCKET_MINUTES = 30;
const BUCKET_MS = BUCKET_MINUTES * 60_000;

type Row = Readonly<{
  placedAt: string;
  amountMinor: number;
  currency: string;
  state: string;
  origin: string;
}>;

type Bucket = { orders: number; onlineOrders: number; amountMinor: number };

/**
 * The orders of the window that are not cancelled, added for each half hour
 * and each currency. An order counts at the time the buyer placed it, by the
 * rule of the order times (`ORDER_PLACED_AT_SQL`).
 */
export function readSalesTimeline(
  database: CommerceDatabase,
  merchantId: string,
  merchantRevision: number,
  window: OrderTimesWindow,
): CommerceSalesTimelineV1 {
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  const rows = database
    .prepare(
      `SELECT ${ORDER_PLACED_AT_SQL} AS placedAt,
         json_extract(o.order_snapshot_json, '$.totals.total.amountMinor') AS amountMinor,
         json_extract(o.order_snapshot_json, '$.totals.total.currency') AS currency,
         json_extract(o.order_snapshot_json, '$.lifecycle.state') AS state,
         json_extract(o.order_snapshot_json, '$.origin.kind') AS origin
       FROM commerce_order o
       WHERE o.merchant_id = ? ORDER BY o.rowid DESC LIMIT ?`,
    )
    .all<Row>(merchantId, SCAN_LIMIT);
  const buckets = new Map<string, Bucket>();
  let ended = false;
  for (const row of rows) {
    const at = Date.parse(row.placedAt);
    if (at < start) {
      ended = true;
      break;
    }
    if (at >= end || row.state === "cancelled") continue;
    const bucketStart = Math.floor(at / BUCKET_MS) * BUCKET_MS;
    const key = `${String(bucketStart)}:${row.currency}`;
    const bucket = buckets.get(key) ?? {
      orders: 0,
      onlineOrders: 0,
      amountMinor: 0,
    };
    bucket.orders += 1;
    if (row.origin === "online") bucket.onlineOrders += 1;
    bucket.amountMinor += row.amountMinor;
    buckets.set(key, bucket);
  }
  return {
    schemaVersion: "commerce.sales-timeline.v1",
    merchantId,
    merchantRevision,
    bucketMinutes: BUCKET_MINUTES,
    truncated: !ended && rows.length === SCAN_LIMIT,
    buckets: [...buckets]
      .map(([key, bucket]): CommerceSalesBucketV1 => {
        const [bucketStart = "0", currency = ""] = key.split(":");
        return {
          start: new Date(Number(bucketStart)).toISOString(),
          currency,
          ...bucket,
        };
      })
      .sort(
        (first, second) =>
          Date.parse(first.start) - Date.parse(second.start) ||
          first.currency.localeCompare(second.currency),
      ),
  };
}
