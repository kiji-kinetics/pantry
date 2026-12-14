import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

/**
 * What the shop sold in one half hour: the orders that buyers placed in it and
 * that are not cancelled. It names no order and no buyer. The channels follow
 * the one rule of the shop day: the counter orders are the orders that are not
 * online, marketplace or agent orders (`ordersByChannel`).
 */
export type SalesBucket = Readonly<{
  /** The start of the half hour, as a UTC instant. */
  start: string;
  currency: string;
  orders: number;
  /** How many of the orders came from an online storefront. */
  onlineOrders: number;
  /** How many came from a marketplace; 0 from an engine before Plan 110 phase 2. */
  marketplaceOrders: number;
  /** How many an agent placed; 0 from an engine before Plan 110 phase 2. */
  agentOrders: number;
  amountMinor: number;
}>;

/** The sales of a window: the half hours with a sale, in the order of time. */
export type SalesTimeline = Readonly<{
  /** True when the window held more orders than this read looked at. */
  truncated: boolean;
  bucketMinutes: number;
  buckets: readonly SalesBucket[];
  /**
   * The IANA time zone of the shop hours, whose midnight starts the shop's
   * day; null when the shop has no hours.
   */
  timeZone: string | null;
}>;

/** The orders of each channel, by the one channel rule of the shop day. */
export type OrdersByChannel = Readonly<{
  counter: number;
  online: number;
  marketplace: number;
  agent: number;
}>;

/**
 * The orders of these buckets for each channel. The counter orders are all
 * orders less the online, marketplace and agent ones, so a reader of an
 * engine before Plan 110 phase 2 counts the other two at the counter.
 */
export function ordersByChannel(
  buckets: readonly SalesBucket[],
): OrdersByChannel {
  const channels = { counter: 0, online: 0, marketplace: 0, agent: 0 };
  for (const bucket of buckets) {
    channels.counter +=
      bucket.orders -
      bucket.onlineOrders -
      bucket.marketplaceOrders -
      bucket.agentOrders;
    channels.online += bucket.onlineOrders;
    channels.marketplace += bucket.marketplaceOrders;
    channels.agent += bucket.agentOrders;
  }
  return channels;
}

const absentIsZero = (value: unknown): value is number | undefined =>
  value === undefined || isNonNegativeInteger(value);

function parseSalesBucket(value: unknown): SalesBucket | null {
  if (
    !isRecord(value) ||
    typeof value.start !== "string" ||
    Number.isNaN(Date.parse(value.start)) ||
    typeof value.currency !== "string" ||
    !isNonNegativeInteger(value.orders) ||
    !isNonNegativeInteger(value.onlineOrders) ||
    !absentIsZero(value.marketplaceOrders) ||
    !absentIsZero(value.agentOrders) ||
    !isNonNegativeInteger(value.amountMinor)
  )
    return null;
  return {
    start: value.start,
    currency: value.currency,
    orders: value.orders,
    onlineOrders: value.onlineOrders,
    marketplaceOrders: value.marketplaceOrders ?? 0,
    agentOrders: value.agentOrders ?? 0,
    amountMinor: value.amountMinor,
  };
}

export function parseSalesTimeline(value: unknown): SalesTimeline {
  const buckets =
    isRecord(value) && Array.isArray(value.buckets)
      ? value.buckets.map(parseSalesBucket)
      : null;
  if (
    !isRecord(value) ||
    typeof value.truncated !== "boolean" ||
    !isNonNegativeInteger(value.bucketMinutes) ||
    value.bucketMinutes === 0 ||
    buckets === null ||
    !buckets.every((bucket): bucket is SalesBucket => bucket !== null) ||
    !(
      value.timeZone === undefined ||
      value.timeZone === null ||
      typeof value.timeZone === "string"
    )
  )
    throw new Error("The sales timeline response is not valid.");
  return {
    truncated: value.truncated,
    bucketMinutes: value.bucketMinutes,
    buckets,
    timeZone: value.timeZone ?? null,
  };
}
