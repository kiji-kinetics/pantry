import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

export type SalesBucket = Readonly<{
  start: string;
  currency: string;
  orders: number;
  onlineOrders: number;
  marketplaceOrders: number;
  agentOrders: number;
  amountMinor: number;
}>;

export type SalesTimeline = Readonly<{
  truncated: boolean;
  bucketMinutes: number;
  buckets: readonly SalesBucket[];
  timeZone: string | null;
}>;

export type OrdersByChannel = Readonly<{
  counter: number;
  online: number;
  marketplace: number;
  agent: number;
}>;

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
