import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

/**
 * What the shop sold in one half hour: the orders that buyers placed in it and
 * that are not cancelled. It names no order and no buyer.
 */
export type SalesBucket = Readonly<{
  /** The start of the half hour, as a UTC instant. */
  start: string;
  currency: string;
  orders: number;
  /** How many of the orders came from an online storefront. */
  onlineOrders: number;
  amountMinor: number;
}>;

/** The sales of a window: the half hours with a sale, in the order of time. */
export type SalesTimeline = Readonly<{
  /** True when the window held more orders than this read looked at. */
  truncated: boolean;
  bucketMinutes: number;
  buckets: readonly SalesBucket[];
}>;

function isSalesBucket(value: unknown): value is SalesBucket {
  return (
    isRecord(value) &&
    typeof value.start === "string" &&
    !Number.isNaN(Date.parse(value.start)) &&
    typeof value.currency === "string" &&
    isNonNegativeInteger(value.orders) &&
    isNonNegativeInteger(value.onlineOrders) &&
    isNonNegativeInteger(value.amountMinor)
  );
}

export function parseSalesTimeline(value: unknown): SalesTimeline {
  if (
    !isRecord(value) ||
    typeof value.truncated !== "boolean" ||
    !isNonNegativeInteger(value.bucketMinutes) ||
    value.bucketMinutes === 0 ||
    !Array.isArray(value.buckets) ||
    !value.buckets.every(isSalesBucket)
  )
    throw new Error("The sales timeline response is not valid.");
  return {
    truncated: value.truncated,
    bucketMinutes: value.bucketMinutes,
    buckets: value.buckets,
  };
}
