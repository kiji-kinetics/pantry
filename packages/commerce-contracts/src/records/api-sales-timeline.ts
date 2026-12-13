// The sales of a time window as totals for each half hour: how many orders
// the shop took and what they took. It holds no order, no line and no buyer,
// so a window of weeks stays small.
import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

const commerceSalesBucketV1Schema = ReadonlyStrictObject({
  /** The start of the half hour, as a UTC instant. */
  start: utcTimestampSchema,
  currency: text,
  /** The orders that buyers placed in the half hour and that are not cancelled. */
  orders: PositiveInteger,
  /** How many of them came from an online storefront. */
  onlineOrders: NonNegativeInteger,
  /**
   * How many came from a marketplace and from an agent, by the channel rule of
   * the shop day (`shopDayChannelOf`). Only an answer to `channels=1` has
   * them, so a reader before Plan 110 phase 2 still reads the answer; the
   * counter orders are the rest.
   */
  marketplaceOrders: Type.Optional(NonNegativeInteger),
  agentOrders: Type.Optional(NonNegativeInteger),
  /** The totals of the orders, added. */
  amountMinor: NonNegativeInteger,
});
export type CommerceSalesBucketV1 = Static<typeof commerceSalesBucketV1Schema>;

const commerceSalesTimelineV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.sales-timeline.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  /** The length of one bucket. */
  bucketMinutes: Type.Literal(30),
  /** True when the window held more orders than this read looked at. */
  truncated: Type.Boolean(),
  /** The half hours with a sale, in the order of time; one row for each currency. */
  buckets: ImmutableArray(commerceSalesBucketV1Schema),
});
export type CommerceSalesTimelineV1 = Static<
  typeof commerceSalesTimelineV1Schema
>;

export const parseCommerceSalesTimelineV1 = wireRecordParser(
  commerceSalesTimelineV1Schema,
);
