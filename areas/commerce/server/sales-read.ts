/**
 * The sales of a window, as the Sales today card of Today counts them: an
 * order that is not cancelled is a sale, at the time the buyer placed it.
 */

type Money = Readonly<{ currency: string; amountMinor: number }>;

type SalesHour = Readonly<{
  /** The start of the hour, as a UTC instant. */
  hourStart: string;
  orders: number;
  /** What the orders of the hour took, one total for each currency. */
  sales: readonly Money[];
}>;

export type SalesToolRead = Readonly<{
  /** True when the window held more orders than this read counts. */
  truncated: boolean;
  summary: Readonly<{
    orders: number;
    cancelledOrders: number;
    ordersByChannel: Readonly<{ counter: number; online: number }>;
    /** What the orders took, one total for each currency. */
    sales: readonly Money[];
  }>;
  /** The hours with a sale, in the order of time. */
  hours: readonly SalesHour[];
}>;

/** What the read needs of one order of the window. */
type OrderOfWindow = Readonly<{
  channel: "online" | "counter";
  amount: Money;
  placedAt: string;
  stage: "preparing" | "ready" | "finished" | "cancelled";
}>;

const HOUR_MS = 60 * 60 * 1000;

function totals(byCurrency: ReadonlyMap<string, number>): readonly Money[] {
  return [...byCurrency].map(([currency, amountMinor]) => ({
    currency,
    amountMinor,
  }));
}

function add(byCurrency: Map<string, number>, money: Money): void {
  byCurrency.set(
    money.currency,
    (byCurrency.get(money.currency) ?? 0) + money.amountMinor,
  );
}

/** The sales of a window of orders, with a total for each hour. */
export function presentSales(
  window: Readonly<{ truncated: boolean; orders: readonly OrderOfWindow[] }>,
): SalesToolRead {
  const all = new Map<string, number>();
  const hours = new Map<
    number,
    { orders: number; sales: Map<string, number> }
  >();
  const ordersByChannel = { counter: 0, online: 0 };
  let cancelledOrders = 0;
  let orders = 0;
  for (const order of window.orders) {
    if (order.stage === "cancelled") {
      cancelledOrders += 1;
      continue;
    }
    orders += 1;
    ordersByChannel[order.channel] += 1;
    add(all, order.amount);
    const hourStart =
      Math.floor(Date.parse(order.placedAt) / HOUR_MS) * HOUR_MS;
    const hour = hours.get(hourStart) ?? { orders: 0, sales: new Map() };
    hour.orders += 1;
    add(hour.sales, order.amount);
    hours.set(hourStart, hour);
  }
  return {
    truncated: window.truncated,
    summary: { orders, cancelledOrders, ordersByChannel, sales: totals(all) },
    hours: [...hours]
      .sort(([left], [right]) => left - right)
      .map(([hourStart, hour]) => ({
        hourStart: new Date(hourStart).toISOString(),
        orders: hour.orders,
        sales: totals(hour.sales),
      })),
  };
}
