// The payments of a time window: each card payment that the provider answered,
// paid or declined. A step has the shape of a failed-payment step, so a decline
// still shows the later try that followed it. A voucher or a bank transfer that
// the buyer has not paid yet is listed apart, with its deadline (Plan 98). It
// names no buyer: the lines and the amount are enough for staff.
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

/** A voucher or a bank transfer that waits for the buyer's money. */
const commerceWaitingPaymentV1Schema = ReadonlyStrictObject({
  paymentAttemptId: normalizedTextSchema,
  checkoutId: normalizedTextSchema,
  method: commercePaymentMethodSchema,
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: normalizedTextSchema,
  }),
  /**
   * The provider's deadline; null until the engine first read the payment
   * from the provider, which it does when the checkout's quote expires.
   */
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
  /** True when the window held more payments than this read returns. */
  truncated: Type.Boolean(),
  steps: ImmutableArray(commercePaymentStepV1Schema),
  /** The payments that wait for the buyer now, the oldest deadline first. */
  waiting: Type.Optional(ImmutableArray(commerceWaitingPaymentV1Schema)),
});
export type CommercePaymentsV1 = Static<typeof commercePaymentsV1Schema>;

export const parseCommercePaymentsV1 = wireRecordParser(
  commercePaymentsV1Schema,
);
