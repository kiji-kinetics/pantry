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
  start: utcTimestampSchema,
  currency: text,
  orders: PositiveInteger,
  onlineOrders: NonNegativeInteger,
  marketplaceOrders: Type.Optional(NonNegativeInteger),
  agentOrders: Type.Optional(NonNegativeInteger),
  amountMinor: NonNegativeInteger,
});
export type CommerceSalesBucketV1 = Static<typeof commerceSalesBucketV1Schema>;

const commerceSalesTimelineV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.sales-timeline.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  bucketMinutes: Type.Literal(30),
  truncated: Type.Boolean(),
  buckets: ImmutableArray(commerceSalesBucketV1Schema),
});
export type CommerceSalesTimelineV1 = Static<
  typeof commerceSalesTimelineV1Schema
>;

export const parseCommerceSalesTimelineV1 = wireRecordParser(
  commerceSalesTimelineV1Schema,
);
