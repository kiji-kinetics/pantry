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
  weekday: Type.Integer({ minimum: 0, maximum: 6 }),
  bucketStartMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
  variantId: text,
  channel: commerceDemandChannelSchema,
  units: PositiveInteger,
  orders: PositiveInteger,
});
export type CommerceSkuDemandBucketV1 = Static<
  typeof commerceSkuDemandBucketV1Schema
>;

const commerceSkuDemandArrivalV1Schema = ReadonlyStrictObject({
  offsetSeconds: NonNegativeInteger,
  variantId: text,
  channel: commerceDemandChannelSchema,
  units: PositiveInteger,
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
  truncated: Type.Boolean(),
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
