import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { commerceFailedPaymentStepV1Schema } from "./api-failed-payments.ts";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { commercePaymentMethodSchema } from "./payment-bindings.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const commercePaymentStepV1Schema = commerceFailedPaymentStepV1Schema;

const commerceWaitingPaymentV1Schema = ReadonlyStrictObject({
  paymentAttemptId: normalizedTextSchema,
  checkoutId: normalizedTextSchema,
  method: commercePaymentMethodSchema,
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: normalizedTextSchema,
  }),
  payBy: Type.Union([utcTimestampSchema, Type.Null()]),
  lines: ImmutableArray(
    ReadonlyStrictObject({
      title: Type.Union([normalizedTextSchema, Type.Null()]),
      quantity: PositiveInteger,
    }),
  ),
});
export type CommerceWaitingPaymentV1 = Static<
  typeof commerceWaitingPaymentV1Schema
>;

const commercePaymentsV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.payments.v1"),
  merchantId: normalizedTextSchema,
  merchantRevision: NonNegativeInteger,
  truncated: Type.Boolean(),
  steps: ImmutableArray(commercePaymentStepV1Schema),
  waiting: Type.Optional(ImmutableArray(commerceWaitingPaymentV1Schema)),
});
export type CommercePaymentsV1 = Static<typeof commercePaymentsV1Schema>;

export const parseCommercePaymentsV1 = wireRecordParser(
  commercePaymentsV1Schema,
);
