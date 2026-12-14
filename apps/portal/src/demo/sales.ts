import type { SalesBucket, SalesTimeline } from "@kiji-kinetics/control-api";

import { HOUR, iso, startOfLocalDay } from "./clock";
import { salesOfDay, type Sale } from "./generate/orders";

/* The reads of the orders that `generate/orders.ts` makes. */

/** The orders of a window, oldest first, with none after now. */
export function salesBetween(
  from: number,
  to: number,
  added: readonly Sale[],
): readonly Sale[] {
  const end = Math.min(to, Date.now() + 1);
  const sales: Sale[] = [];
  for (
    let day = startOfLocalDay(from);
    day < end;
    day = startOfLocalDay(day + 36 * HOUR)
  )
    sales.push(...salesOfDay(day));
  return [...sales, ...added]
    .filter((sale) => sale.at >= from && sale.at < end)
    .sort((left, right) => left.at - right.at);
}

/**
 * What the orders took for each half hour, as the Platform reports it. The
 * demo has no marketplace and no agent order. Its sales follow the browser's
 * day, so the answer names the browser's zone as the shop's.
 */
export function salesTimeline(
  sales: readonly Pick<Sale, "at" | "online" | "amountMinor">[],
): SalesTimeline {
  const half = HOUR / 2;
  const buckets = new Map<
    number,
    { -readonly [Key in keyof Omit<SalesBucket, "start" | "currency">]: number }
  >();
  for (const sale of sales) {
    const start = Math.floor(sale.at / half) * half;
    const bucket = buckets.get(start) ?? {
      orders: 0,
      onlineOrders: 0,
      marketplaceOrders: 0,
      agentOrders: 0,
      amountMinor: 0,
    };
    bucket.orders += 1;
    if (sale.online) bucket.onlineOrders += 1;
    bucket.amountMinor += sale.amountMinor;
    buckets.set(start, bucket);
  }
  return {
    truncated: false,
    bucketMinutes: 30,
    buckets: [...buckets]
      .sort(([left], [right]) => left - right)
      .map(([start, bucket]) => ({
        start: iso(start),
        currency: "JPY",
        ...bucket,
      })),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
