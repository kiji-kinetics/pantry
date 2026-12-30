import { Type, type Static } from "typebox";
import { OpenObject } from "@kiji-kinetics/contract-schema";
import {
  commerceMerchantIdSchema,
  integrationAccountIdSchema,
  organisationIdSchema,
  resourceIdSchema,
} from "./identifiers.ts";
import { moneySchema } from "./money.ts";
import { commerceTimestampSchema } from "./provenance.ts";
import {
  supplierPayoutAmountBasisSchema,
  wiseFundingModeSchema,
} from "./supplier-payout.ts";

const decimalRateSchema = Type.String();

const supplierPayoutSubjectSchema = OpenObject({
  payoutId: resourceIdSchema,
  organisationId: organisationIdSchema,
  merchantId: commerceMerchantIdSchema,
  supplierId: resourceIdSchema,
  payableId: resourceIdSchema,
  purchaseRequestId: resourceIdSchema,
});

const observedProviderFeeSchema = OpenObject({
  amount: moneySchema,
  observedAt: commerceTimestampSchema,
});

const supplierPayoutApprovalSealSchema = OpenObject({
  approvalDigest: Type.String(),
  executionDeadline: commerceTimestampSchema,
  idempotencyKey: Type.String(),
});
export type SupplierPayoutApprovalSeal = Static<
  typeof supplierPayoutApprovalSealSchema
>;

const gmoAozoraPayoutPlanSchema = OpenObject({
  subject: supplierPayoutSubjectSchema,
  integrationAccountId: integrationAccountIdSchema,
  sourceAccountId: resourceIdSchema,
  destinationRevisionId: resourceIdSchema,
  maskedDestinationSummary: Type.String(),
  amountBasis: supplierPayoutAmountBasisSchema,
  recipientAmount: moneySchema,
  observedFee: observedProviderFeeSchema,
  feeCeiling: moneySchema,
  requestedTransferDate: commerceTimestampSchema,
  supplierReference: Type.String(),
  seal: supplierPayoutApprovalSealSchema,
});

const wiseBusinessPayoutPlanSchema = OpenObject({
  subject: supplierPayoutSubjectSchema,
  integrationAccountId: integrationAccountIdSchema,
  profileId: resourceIdSchema,
  funding: wiseFundingModeSchema,
  destinationRevisionId: resourceIdSchema,
  providerRecipientId: resourceIdSchema,
  quoteId: resourceIdSchema,
  paymentOptionId: resourceIdSchema,
  payInMethod: Type.String(),
  payOutMethod: Type.String(),
  amountBasis: supplierPayoutAmountBasisSchema,
  sourceTotal: moneySchema,
  targetAmount: moneySchema,
  feeTotal: moneySchema,
  taxTotal: moneySchema,
  feeCeiling: moneySchema,
  rate: decimalRateSchema,
  rateExpiresAt: commerceTimestampSchema,
  transferRequirementsDigest: Type.String(),
  customerTransactionId: Type.String(),
  supplierReference: Type.String(),
  seal: supplierPayoutApprovalSealSchema,
});

const supplierPayoutExecutionPlanSchema = Type.Union([
  Type.Intersect([
    OpenObject({ kind: Type.Literal("gmo_aozora") }),
    gmoAozoraPayoutPlanSchema,
  ]),
  Type.Intersect([
    OpenObject({ kind: Type.Literal("wise") }),
    wiseBusinessPayoutPlanSchema,
  ]),
]);
export type SupplierPayoutExecutionPlan = Static<
  typeof supplierPayoutExecutionPlanSchema
>;
