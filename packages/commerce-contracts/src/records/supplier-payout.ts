import { Type, type Static } from "typebox";
import { OpenObject } from "@kiji-kinetics/contract-schema";
import { integrationAccountIdSchema, resourceIdSchema } from "./identifiers.ts";
import { moneySchema } from "./money.ts";
import { commerceTimestampSchema } from "./provenance.ts";

const payoutIndeterminateOperationSchema = Type.Union([
  OpenObject({
    kind: Type.Literal("transfer_creation"),
    requestIdentity: Type.String(),
  }),
  OpenObject({
    kind: Type.Literal("funding"),
    providerTransferId: resourceIdSchema,
    fundingOperationId: resourceIdSchema,
  }),
]);
export type PayoutIndeterminateOperation = Static<
  typeof payoutIndeterminateOperationSchema
>;

export const wiseFundingModeSchema = Type.Literal("balance");

const supplierPayoutProviderBindingSchema = Type.Union([
  OpenObject({
    kind: Type.Literal("gmo_aozora_private"),
    integrationAccountId: integrationAccountIdSchema,
    sourceAccountId: resourceIdSchema,
    destinationRevisionId: resourceIdSchema,
  }),
  OpenObject({
    kind: Type.Literal("wise_enterprise_payouts"),
    integrationAccountId: integrationAccountIdSchema,
    profileId: resourceIdSchema,
    funding: wiseFundingModeSchema,
    destinationRevisionId: resourceIdSchema,
  }),
]);
export type SupplierPayoutProviderBinding = Static<
  typeof supplierPayoutProviderBindingSchema
>;

export const supplierPayoutAmountBasisSchema =
  Type.Literal("recipient_receives");

const supplierPayoutFailureSchema = Type.Union([
  Type.Literal("insufficient_funds"),
  Type.Literal("destination_rejected"),
  Type.Literal("provider_rejected"),
  Type.Literal("approval_expired"),
]);

const supplierPayoutStateSchema = Type.Union([
  OpenObject({
    kind: Type.Literal("approval_pending"),
    proposalId: resourceIdSchema,
    expiresAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("approved"),
    approvalReceiptId: resourceIdSchema,
    approvalDigest: Type.String(),
    executionDeadline: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("submitting"),
    attemptId: resourceIdSchema,
    submittedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("provider_action_required"),
    attemptId: resourceIdSchema,
    providerTransferId: resourceIdSchema,
    actionCode: Type.String(),
    observedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("provider_pending"),
    providerTransferId: resourceIdSchema,
    providerState: Type.String(),
    observedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("settled"),
    providerTransferId: resourceIdSchema,
    receiptReference: Type.String(),
    settledAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("return_pending"),
    providerTransferId: resourceIdSchema,
    observedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("returned"),
    providerTransferId: resourceIdSchema,
    payableRestorationReceiptId: resourceIdSchema,
    returnedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("reversal_pending"),
    providerTransferId: resourceIdSchema,
    observedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("reversed"),
    providerTransferId: resourceIdSchema,
    payableRestorationReceiptId: resourceIdSchema,
    reversedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("failed"),
    failure: supplierPayoutFailureSchema,
    providerEvidenceId: resourceIdSchema,
    failedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("indeterminate"),
    attemptId: resourceIdSchema,
    operation: payoutIndeterminateOperationSchema,
    nextInquiryAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("cancelled"),
    cancelledAt: commerceTimestampSchema,
  }),
]);
export type SupplierPayoutState = Static<typeof supplierPayoutStateSchema>;

const supplierPayoutSchema = OpenObject({
  payoutId: resourceIdSchema,
  payableId: resourceIdSchema,
  supplierId: resourceIdSchema,
  purchaseRequestId: resourceIdSchema,
  binding: supplierPayoutProviderBindingSchema,
  amountBasis: supplierPayoutAmountBasisSchema,
  recipientAmount: moneySchema,
  feeCeiling: moneySchema,
  idempotencyKey: Type.String(),
  state: supplierPayoutStateSchema,
});
export type SupplierPayout = Static<typeof supplierPayoutSchema>;
