import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { orderChannelSchema } from "./order-channel.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

const commerceOrderTimeV1Schema = ReadonlyStrictObject({
  orderId: text,
  code: text,
  channel: orderChannelSchema,
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: text,
  }),
  placedAt: utcTimestampSchema,
  expectedBy: Type.Union([utcTimestampSchema, Type.Null()]),
  stage: Type.Union([
    Type.Literal("preparing"),
    Type.Literal("ready"),
    Type.Literal("finished"),
    Type.Literal("cancelled"),
  ]),
  stageAt: Type.Union([utcTimestampSchema, Type.Null()]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: Type.Union([text, Type.Null()]),
      quantity: PositiveInteger,
      variantId: Type.Optional(text),
    }),
  ),
});
export type CommerceOrderTimeV1 = Static<typeof commerceOrderTimeV1Schema>;

const commerceOrderTimesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.order-times.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  truncated: Type.Boolean(),
  orders: ImmutableArray(commerceOrderTimeV1Schema),
});
export type CommerceOrderTimesV1 = Static<typeof commerceOrderTimesV1Schema>;

export const parseCommerceOrderTimesV1 = wireRecordParser(
  commerceOrderTimesV1Schema,
);
