// Per-SKU demand timeline of one location (Plan 107 phase 1A; also serves Plan
// 106 phase 2 D6 per-product weekday curves). Two modes over one read:
// - `buckets`: local-time counts by `(localDate, weekday, bucketStartMinute, variantId, channel)`
//   over up to 57 days (8 weeks plus a DST day).
// - `exact`: anonymized arrival offsets by `(offsetSeconds, variantId, channel)`
//   over up to 48 hours for single-day replay.
// Holds no `orderId` and no customer data.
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

/** A local date, `YYYY-MM-DD`, in the time zone of the read. */
const localDateSchema = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });

const commerceDemandChannelSchema = Type.Union([
  Type.Literal("online"),
  Type.Literal("point_of_sale"),
  Type.Literal("marketplace"),
  Type.Literal("agent"),
]);
export type CommerceDemandChannel = Static<typeof commerceDemandChannelSchema>;

const commerceSkuDemandBucketMinutesSchema = Type.Union([
  Type.Literal(15),
  Type.Literal(30),
  Type.Literal(60),
]);
export type CommerceSkuDemandBucketMinutes = Static<
  typeof commerceSkuDemandBucketMinutesSchema
>;

const commerceSkuDemandBucketV1Schema = ReadonlyStrictObject({
  localDate: localDateSchema,
  /** 0 is Sunday, as `Date.getDay`. */
  weekday: Type.Integer({ minimum: 0, maximum: 6 }),
  /** Minutes since local midnight (`0..1439`), aligned to `bucketMinutes`. */
  bucketStartMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
  variantId: text,
  channel: commerceDemandChannelSchema,
  /** Whole pieces across non-cancelled orders at the location in this bucket. */
  units: PositiveInteger,
  /** Distinct non-cancelled orders containing this variant in this bucket. */
  orders: PositiveInteger,
});
export type CommerceSkuDemandBucketV1 = Static<
  typeof commerceSkuDemandBucketV1Schema
>;

const commerceSkuDemandArrivalV1Schema = ReadonlyStrictObject({
  /** Whole seconds from `start` to the order's `placedAt` instant. */
  offsetSeconds: NonNegativeInteger,
  variantId: text,
  channel: commerceDemandChannelSchema,
  /** Whole pieces across non-cancelled orders at this offset. */
  units: PositiveInteger,
  /** Distinct non-cancelled orders containing this variant at this offset. */
  orders: PositiveInteger,
});
export type CommerceSkuDemandArrivalV1 = Static<
  typeof commerceSkuDemandArrivalV1Schema
>;

const commonFields = {
  schemaVersion: Type.Literal("commerce.sku-demand-timeline.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  locationId: text,
  timeZone: text,
  start: utcTimestampSchema,
  end: utcTimestampSchema,
  /** True when the window held more orders than this read looked at. */
  truncated: Type.Boolean(),
  /** Orders in the window that name no location and have no fulfillment. */
  ordersWithoutLocation: NonNegativeInteger,
} as const;

const commerceSkuDemandTimelineBucketsV1Schema = ReadonlyStrictObject({
  ...commonFields,
  mode: Type.Literal("buckets"),
  bucketMinutes: commerceSkuDemandBucketMinutesSchema,
  buckets: ImmutableArray(commerceSkuDemandBucketV1Schema),
});

const commerceSkuDemandTimelineExactV1Schema = ReadonlyStrictObject({
  ...commonFields,
  mode: Type.Literal("exact"),
  arrivals: ImmutableArray(commerceSkuDemandArrivalV1Schema),
});

const commerceSkuDemandTimelineV1Schema = Type.Union([
  commerceSkuDemandTimelineBucketsV1Schema,
  commerceSkuDemandTimelineExactV1Schema,
]);
export type CommerceSkuDemandTimelineV1 = Static<
  typeof commerceSkuDemandTimelineV1Schema
>;

export const parseCommerceSkuDemandTimelineV1 = wireRecordParser(
  commerceSkuDemandTimelineV1Schema,
);
