import { Type, type Static } from "typebox";

const customerStateSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("erased"),
]);
export type CustomerState = Static<typeof customerStateSchema>;

const discountStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("inactive"),
]);
export type DiscountStatus = Static<typeof discountStatusSchema>;

const returnStateSchema = Type.Union([
  Type.Literal("requested"),
  Type.Literal("authorized"),
  Type.Literal("rejected"),
  Type.Literal("received"),
  Type.Literal("closed"),
]);
export type ReturnState = Static<typeof returnStateSchema>;

const storedValueAccountStatusSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("disabled"),
]);
export type StoredValueAccountStatus = Static<
  typeof storedValueAccountStatusSchema
>;

const webhookSubscriptionStateSchema = Type.Union([
  Type.Literal("active"),
  Type.Literal("failing"),
]);
export type WebhookSubscriptionState = Static<
  typeof webhookSubscriptionStateSchema
>;

const purchaseRequestStatusSchema = Type.Union([
  Type.Literal("needs_review"),
  Type.Literal("requested"),
  Type.Literal("expected"),
  Type.Literal("partial"),
  Type.Literal("late"),
  Type.Literal("received"),
]);
export type PurchaseRequestStatus = Static<typeof purchaseRequestStatusSchema>;
