// The sales of a window as totals for each half hour (spec section 14). The
// read takes five values of each order and no fulfillment, so a window of weeks
// stays small. It scans the orders newest first (`scanNewestFirst`).
import type {
  CommerceSalesBucketV1,
  CommerceSalesTimelineV1,
} from "@kiji-kinetics/commerce-client";
import { shopDayChannelOf } from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import type { CommerceDatabase } from "../database.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";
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
  origin: "point_of_sale" | "online" | "marketplace" | "agent";
}>;

type Bucket = {
  orders: number;
  onlineOrders: number;
  marketplaceOrders: number;
  agentOrders: number;
  amountMinor: number;
};

/**
 * The orders of the window that are not cancelled, added for each half hour
 * and each currency. An order counts at the time the buyer placed it, by the
 * rule of the order times (`ORDER_PLACED_AT_SQL`). With `channels` each
 * bucket also counts the marketplace and the agent orders, by the one channel
 * rule of the shop day (`shopDayChannelOf`); without it the bucket has only
 * the fields of a reader before Plan 110 phase 2, whose objects are strict.
 */
export function readSalesTimeline(
  database: CommerceDatabase,
  merchantId: string,
  merchantRevision: number,
  window: OrderTimesWindow,
  channels: boolean,
): CommerceSalesTimelineV1 {
  const scan = scanNewestFirst<Row>(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: `${ORDER_PLACED_AT_SQL} AS placedAt,
         json_extract(o.order_snapshot_json, '$.totals.total.amountMinor') AS amountMinor,
         json_extract(o.order_snapshot_json, '$.totals.total.currency') AS currency,
         json_extract(o.order_snapshot_json, '$.lifecycle.state') AS state,
         json_extract(o.order_snapshot_json, '$.origin.kind') AS origin`,
      merchantId,
    },
    { start: Date.parse(window.start), end: Date.parse(window.end) },
    (row) => Date.parse(row.placedAt),
    SCAN_LIMIT,
  );
  const buckets = new Map<string, Bucket>();
  for (const row of scan.rows) {
    if (row.state === "cancelled") continue;
    const at = Date.parse(row.placedAt);
    const bucketStart = Math.floor(at / BUCKET_MS) * BUCKET_MS;
    const key = `${String(bucketStart)}:${row.currency}`;
    const bucket = buckets.get(key) ?? {
      orders: 0,
      onlineOrders: 0,
      marketplaceOrders: 0,
      agentOrders: 0,
      amountMinor: 0,
    };
    bucket.orders += 1;
    const channel = shopDayChannelOf(row.origin);
    if (channel !== "counter") bucket[`${channel}Orders`] += 1;
    bucket.amountMinor += row.amountMinor;
    buckets.set(key, bucket);
  }
  return {
    schemaVersion: "commerce.sales-timeline.v1",
    merchantId,
    merchantRevision,
    bucketMinutes: BUCKET_MINUTES,
    truncated: scan.truncated,
    buckets: [...buckets]
      .map(([key, bucket]): CommerceSalesBucketV1 => {
        const [bucketStart = "0", currency = ""] = key.split(":");
        const { marketplaceOrders, agentOrders, ...counts } = bucket;
        return {
          start: new Date(Number(bucketStart)).toISOString(),
          currency,
          ...counts,
          ...(channels ? { marketplaceOrders, agentOrders } : {}),
        };
      })
      .sort(
        (first, second) =>
          Date.parse(first.start) - Date.parse(second.start) ||
          first.currency.localeCompare(second.currency),
      ),
  };
}
