import {
  ordersByChannel,
  type OrdersByChannel,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";

/**
 * The sales of a window, as the Sales today card of Today counts them: an
 * order that is not cancelled is a sale, at the time the buyer placed it. The
 * commerce engine adds the orders for each half hour; this adds the totals.
 * The channels follow the one rule of the shop day (Plan 110 phase 2).
 */

type Money = Readonly<{ currency: string; amountMinor: number }>;

export type SalesToolRead = Readonly<{
  /** True when the window held more orders than this read counts. */
  truncated: boolean;
  summary: Readonly<{
    orders: number;
    ordersByChannel: OrdersByChannel;
    /** What the orders took, one total for each currency. */
    sales: readonly Money[];
  }>;
  bucketMinutes: number;
  /** The half hours with a sale, in the order of time. */
  buckets: readonly Readonly<{
    /** The start of the half hour, as a UTC instant. */
    start: string;
    orders: number;
    /** What the orders of the half hour took, one total for each currency. */
    sales: readonly Money[];
  }>[];
}>;

/** The sales of a window, with the totals of the whole window. */
export function presentSales(
  timeline: Pick<SalesTimeline, "truncated" | "bucketMinutes" | "buckets">,
): SalesToolRead {
  const all = new Map<string, number>();
  const byStart = new Map<string, { orders: number; sales: Money[] }>();
  let orders = 0;
  for (const bucket of timeline.buckets) {
    orders += bucket.orders;
    all.set(
      bucket.currency,
      (all.get(bucket.currency) ?? 0) + bucket.amountMinor,
    );
    const half = byStart.get(bucket.start) ?? { orders: 0, sales: [] };
    half.orders += bucket.orders;
    half.sales.push({
      currency: bucket.currency,
      amountMinor: bucket.amountMinor,
    });
    byStart.set(bucket.start, half);
  }
  return {
    truncated: timeline.truncated,
    summary: {
      orders,
      ordersByChannel: ordersByChannel(timeline.buckets),
      sales: [...all].map(([currency, amountMinor]) => ({
        currency,
        amountMinor,
      })),
    },
    bucketMinutes: timeline.bucketMinutes,
    buckets: [...byStart].map(([start, half]) => ({ start, ...half })),
  };
}
