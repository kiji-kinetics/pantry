// How long each order of a time window took: when it was placed, when the shop
// said it would be ready, and when that part of the work finished. It names no
// buyer: the lines and the pickup code are enough for staff.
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
  /** The pickup code that staff and the buyer use for this order. */
  code: text,
  /** `marketplace` and `agent` only in an answer to `channels=1`. */
  channel: orderChannelSchema,
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: text,
  }),
  placedAt: utcTimestampSchema,
  /** The earliest time that a fulfillment promised; null with no fulfillment. */
  expectedBy: Type.Union([utcTimestampSchema, Type.Null()]),
  /** What the order is waiting for, or how it ended. */
  stage: Type.Union([
    Type.Literal("preparing"),
    Type.Literal("ready"),
    Type.Literal("finished"),
    Type.Literal("cancelled"),
  ]),
  /** When the stage began; null while the order is preparing. */
  stageAt: Type.Union([utcTimestampSchema, Type.Null()]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: Type.Union([text, Type.Null()]),
      quantity: PositiveInteger,
      /** The variant that the line sells, so an app can show its photo. */
      variantId: Type.Optional(text),
    }),
  ),
});
export type CommerceOrderTimeV1 = Static<typeof commerceOrderTimeV1Schema>;

const commerceOrderTimesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.order-times.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  /** True when the window held more orders than this read returns. */
  truncated: Type.Boolean(),
  orders: ImmutableArray(commerceOrderTimeV1Schema),
});
export type CommerceOrderTimesV1 = Static<typeof commerceOrderTimesV1Schema>;

export const parseCommerceOrderTimesV1 = wireRecordParser(
  commerceOrderTimesV1Schema,
);
