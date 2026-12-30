import type {
  CommerceSalesBucketV1,
  CommerceSalesTimelineV1,
} from "@kiji-kinetics/commerce-client";
import { orderChannelOf } from "@kiji-kinetics/commerce-contracts/records/order-channel";
import type { CommerceDatabase } from "../database.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";
import { ORDER_PLACED_AT_SQL, type OrderTimesWindow } from "./order-times.ts";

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
    const channel = orderChannelOf(row.origin);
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
