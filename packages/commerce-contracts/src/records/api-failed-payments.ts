import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { commercePaymentMethodSchema } from "./payment-bindings.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

export const commerceFailedPaymentStepV1Schema = ReadonlyStrictObject({
  paymentAttemptId: text,
  follows: Type.Union([text, Type.Null()]),
  channel: Type.Union([Type.Literal("online"), Type.Literal("counter")]),
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: text,
  }),
  at: utcTimestampSchema,
  state: Type.Union([Type.Literal("declined"), Type.Literal("paid")]),
  method: Type.Optional(commercePaymentMethodSchema),
  reasonCode: Type.Union([text, Type.Null()]),
  orderCode: Type.Union([text, Type.Null()]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: Type.Union([text, Type.Null()]),
      quantity: PositiveInteger,
    }),
  ),
});
export type CommerceFailedPaymentStepV1 = Static<
  typeof commerceFailedPaymentStepV1Schema
>;

const commerceFailedPaymentsV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.failed-payments.v1"),
  merchantId: text,
  merchantRevision: NonNegativeInteger,
  truncated: Type.Boolean(),
  steps: ImmutableArray(commerceFailedPaymentStepV1Schema),
});
export type CommerceFailedPaymentsV1 = Static<
  typeof commerceFailedPaymentsV1Schema
>;

export const parseCommerceFailedPaymentsV1 = wireRecordParser(
  commerceFailedPaymentsV1Schema,
);
