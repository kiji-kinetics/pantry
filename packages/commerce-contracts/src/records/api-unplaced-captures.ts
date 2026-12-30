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

export const UNANSWERED_REFUND_REASON = "refund_unanswered";

const unplacedCaptureResolutionSchema = Type.Union([
  Type.Literal("refunded"),
  Type.Literal("placed_by_hand"),
]);

const unplacedCaptureLifecycleSchema = Type.Union([
  ReadonlyStrictObject({ state: Type.Literal("capture_unplaced") }),
  ReadonlyStrictObject({
    state: Type.Literal("resolved"),
    resolution: unplacedCaptureResolutionSchema,
    note: Type.Union([text, Type.Null()]),
    resolvedAt: utcTimestampSchema,
  }),
]);
export type UnplacedCaptureLifecycle = Static<
  typeof unplacedCaptureLifecycleSchema
>;

const commerceUnplacedCaptureV1Schema = ReadonlyStrictObject({
  paymentAttemptId: text,
  checkoutId: text,
  revision: PositiveInteger,
  amount: ReadonlyStrictObject({
    amountMinor: NonNegativeInteger,
    currency: text,
  }),
  providerPaymentReference: text,
  reason: text,
  openedAt: utcTimestampSchema,
  lifecycle: unplacedCaptureLifecycleSchema,
});
export type CommerceUnplacedCaptureV1 = Static<
  typeof commerceUnplacedCaptureV1Schema
>;

const commerceUnplacedCapturesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.unplaced-captures.v1"),
  merchantId: text,
  captures: ImmutableArray(commerceUnplacedCaptureV1Schema),
});
export type CommerceUnplacedCapturesV1 = Static<
  typeof commerceUnplacedCapturesV1Schema
>;

export const parseCommerceUnplacedCaptureV1 = wireRecordParser(
  commerceUnplacedCaptureV1Schema,
);
export const parseCommerceUnplacedCapturesV1 = wireRecordParser(
  commerceUnplacedCapturesV1Schema,
);

const resolveCommerceUnplacedCaptureV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.resolve-unplaced-capture.v1"),
  expectedRevision: PositiveInteger,
  resolution: unplacedCaptureResolutionSchema,
  note: Type.Optional(text),
});
export type ResolveCommerceUnplacedCaptureV1 = Static<
  typeof resolveCommerceUnplacedCaptureV1Schema
>;

export const parseResolveCommerceUnplacedCaptureV1 = wireRecordParser(
  resolveCommerceUnplacedCaptureV1Schema,
);
