import type { SalesTimeline } from "@kiji-kinetics/control-api";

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

/** What the orders took for each half hour, as the engine reports it. */
export function salesTimeline(
  sales: readonly Pick<Sale, "at" | "online" | "amountMinor">[],
): SalesTimeline {
  const half = HOUR / 2;
  const buckets = new Map<
    number,
    { orders: number; onlineOrders: number; amountMinor: number }
  >();
  for (const sale of sales) {
    const start = Math.floor(sale.at / half) * half;
    const bucket = buckets.get(start) ?? {
      orders: 0,
      onlineOrders: 0,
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
  };
}
