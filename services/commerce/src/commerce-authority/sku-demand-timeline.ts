// Per-SKU demand timeline of one location (Plan 107 phase 1A, spec section 14;
// also serves Plan 106 phase 2 D6 per-product weekday curves). Scans orders
// newest first (`scanNewestFirst`), matches locations by the Plan 106 rule,
// buckets in local time (`buckets` mode, up to 57 days) or emits anonymized
// second offsets (`exact` mode, up to 48 hours). Writes nothing and holds no
// `orderId` or customer data.
import type {
  CommerceDemandChannel,
  CommerceResourcesV1,
  CommerceSkuDemandArrivalV1,
  CommerceSkuDemandBucketMinutes,
  CommerceSkuDemandBucketV1,
  CommerceSkuDemandTimelineV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceDatabase } from "../database.ts";
import {
  fulfillmentLocations,
  isKnownTimeZone,
  localClockReader,
  orderBelongsToLocation,
  orderLines,
  type LocationOrderRow,
} from "./local-order-window.ts";
import { scanNewestFirst } from "./newest-first-scan.ts";
import { ORDER_PLACED_AT_SQL } from "./order-times.ts";

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
/** 8 weeks plus a day for a DST change, matching `sell-out-report.ts`. */
const MAX_BUCKETS_WINDOW_MS = (8 * 7 + 1) * DAY_MS;
const MAX_EXACT_WINDOW_MS = 48 * HOUR_MS;
/** The rows that one scan looks at, the most recent first. */
const ORDER_SCAN_LIMIT = 60_000;

export type SkuDemandTimelineQuery =
  | Readonly<{
      mode: "buckets";
      locationId: string;
      timeZone: string;
      start: string;
      end: string;
      bucketMinutes: CommerceSkuDemandBucketMinutes;
    }>
  | Readonly<{
      mode: "exact";
      locationId: string;
      timeZone: string;
      start: string;
      end: string;
    }>;

/** The query of `GET …/reports/sku-demand-timeline`, or null when invalid. */
export function parseSkuDemandTimelineQuery(
  params: URLSearchParams,
): SkuDemandTimelineQuery | null {
  const locationId = params.get("locationId") ?? "";
  const timeZone = params.get("timeZone") ?? "";
  const start = Date.parse(params.get("start") ?? "");
  const end = Date.parse(params.get("end") ?? "");
  const rawMode = params.get("mode") ?? "buckets";
  if (
    locationId.length === 0 ||
    !isKnownTimeZone(timeZone) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end
  )
    return null;
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();
  if (rawMode === "exact") {
    if (
      end - start > MAX_EXACT_WINDOW_MS ||
      params.get("bucketMinutes") !== null
    )
      return null;
    return {
      mode: "exact",
      locationId,
      timeZone,
      start: startIso,
      end: endIso,
    };
  }
  if (rawMode !== "buckets" || end - start > MAX_BUCKETS_WINDOW_MS) return null;
  const rawBucket = params.get("bucketMinutes");
  const bucketMinutes = parseBucketMinutes(rawBucket);
  if (bucketMinutes === null) return null;
  return {
    mode: "buckets",
    locationId,
    timeZone,
    start: startIso,
    end: endIso,
    bucketMinutes,
  };
}

function parseBucketMinutes(
  raw: string | null,
): CommerceSkuDemandBucketMinutes | null {
  if (raw === null || raw === "30") return 30;
  if (raw === "15") return 15;
  if (raw === "60") return 60;
  return null;
}

type LineRow = LocationOrderRow & Readonly<{ lines: string }>;

function parseChannel(raw: string): CommerceDemandChannel | null {
  switch (raw) {
    case "online":
    case "point_of_sale":
    case "marketplace":
    case "agent":
      return raw;
    default:
      return null;
  }
}

export function readSkuDemandTimeline(
  input: Readonly<{
    database: CommerceDatabase;
    merchantId: string;
    merchantRevision: number;
    locations: CommerceResourcesV1["locations"];
    query: SkuDemandTimelineQuery;
  }>,
): CommerceSkuDemandTimelineV1 | undefined {
  const { database, merchantId, locations, query } = input;
  if (!locations.some((location) => location.id === query.locationId))
    return undefined;
  const start = Date.parse(query.start);
  const end = Date.parse(query.end);
  const onlyLocation = locations.length === 1;
  const fulfilledAt = fulfillmentLocations(database, merchantId, start);
  const scan = scanNewestFirst<LineRow>(
    database,
    {
      table: "commerce_order",
      alias: "o",
      columns: `o.resource_id AS orderId, ${ORDER_PLACED_AT_SQL} AS placedAt,
        o.lifecycle_state AS state, o.origin_kind AS originKind,
        json_extract(o.order_snapshot_json, '$.origin.locationId') AS originLocationId,
        json_extract(o.order_snapshot_json, '$.lineItems') AS lines`,
      merchantId,
    },
    { start, end },
    (row) => Date.parse(row.placedAt),
    ORDER_SCAN_LIMIT,
  );

  const matched: Readonly<{
    at: number;
    channel: CommerceDemandChannel;
    lines: ReadonlyMap<string, number>;
  }>[] = [];
  let ordersWithoutLocation = 0;
  for (const row of scan.rows) {
    if (row.state === "cancelled") continue;
    if (
      row.originKind !== "point_of_sale" &&
      !onlyLocation &&
      !fulfilledAt.has(row.orderId)
    )
      ordersWithoutLocation += 1;
    if (
      !orderBelongsToLocation(row, query.locationId, onlyLocation, fulfilledAt)
    )
      continue;
    const channel = parseChannel(row.originKind);
    if (channel === null) continue;
    matched.push({
      at: Date.parse(row.placedAt),
      channel,
      lines: variantUnitsInOrder(row.lines),
    });
  }

  const base = {
    schemaVersion: "commerce.sku-demand-timeline.v1" as const,
    merchantId,
    merchantRevision: input.merchantRevision,
    locationId: query.locationId,
    timeZone: query.timeZone,
    start: query.start,
    end: query.end,
    truncated: scan.truncated,
    ordersWithoutLocation,
  };

  if (query.mode === "exact") {
    const arrivals = new Map<
      string,
      {
        offsetSeconds: number;
        variantId: string;
        channel: CommerceDemandChannel;
        units: number;
        orders: number;
      }
    >();
    for (const order of matched) {
      const offsetSeconds = Math.max(0, Math.floor((order.at - start) / 1000));
      for (const [variantId, units] of order.lines) {
        const key = `${String(offsetSeconds)}\0${variantId}\0${order.channel}`;
        const existing = arrivals.get(key);
        if (existing === undefined)
          arrivals.set(key, {
            offsetSeconds,
            variantId,
            channel: order.channel,
            units,
            orders: 1,
          });
        else {
          existing.units += units;
          existing.orders += 1;
        }
      }
    }
    const sorted: CommerceSkuDemandArrivalV1[] = [...arrivals.values()].sort(
      (first, second) =>
        first.offsetSeconds - second.offsetSeconds ||
        first.variantId.localeCompare(second.variantId) ||
        first.channel.localeCompare(second.channel),
    );
    return { ...base, mode: "exact", arrivals: sorted };
  }

  const clock = localClockReader(query.timeZone);
  const buckets = new Map<
    string,
    {
      localDate: string;
      weekday: number;
      bucketStartMinute: number;
      variantId: string;
      channel: CommerceDemandChannel;
      units: number;
      orders: number;
    }
  >();
  for (const order of matched) {
    const local = clock(order.at);
    const bucketStartMinute =
      Math.floor(local.minuteOfDay / query.bucketMinutes) * query.bucketMinutes;
    for (const [variantId, units] of order.lines) {
      const key = `${local.date}\0${String(bucketStartMinute)}\0${variantId}\0${order.channel}`;
      const existing = buckets.get(key);
      if (existing === undefined)
        buckets.set(key, {
          localDate: local.date,
          weekday: local.weekday,
          bucketStartMinute,
          variantId,
          channel: order.channel,
          units,
          orders: 1,
        });
      else {
        existing.units += units;
        existing.orders += 1;
      }
    }
  }
  const sorted: CommerceSkuDemandBucketV1[] = [...buckets.values()].sort(
    (first, second) =>
      first.localDate.localeCompare(second.localDate) ||
      first.bucketStartMinute - second.bucketStartMinute ||
      first.variantId.localeCompare(second.variantId) ||
      first.channel.localeCompare(second.channel),
  );
  return {
    ...base,
    mode: "buckets",
    bucketMinutes: query.bucketMinutes,
    buckets: sorted,
  };
}

/** Positive whole pieces per variant inside one order (so `orders` counts distinct orders). */
function variantUnitsInOrder(json: string): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const line of orderLines(json)) {
    if (line.pieces <= 0) continue;
    counts.set(line.variantId, (counts.get(line.variantId) ?? 0) + line.pieces);
  }
  return counts;
}
