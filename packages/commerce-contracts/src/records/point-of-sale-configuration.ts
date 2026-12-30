import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  StrictObject,
  recordParser,
} from "@kiji-kinetics/contract-schema";
import { storefrontTaxConfigurationSchema } from "./commerce-records.ts";
import { identityTextSchema } from "./commerce-fields.ts";
import { currencyCodeTextSchema, normalizedTextSchema } from "./fields.ts";
import type { CommerceMerchantId } from "./identifiers.ts";

const pointOfSaleItemPolicySchema = StrictObject({
  variantId: normalizedTextSchema,
  maxQuantityPerLine: PositiveInteger,
});
type PointOfSaleItemPolicy = Static<typeof pointOfSaleItemPolicySchema>;

const pointOfSaleCatalogScopeSchema = Type.Union([
  StrictObject({ kind: Type.Literal("supported_items") }),
  StrictObject({
    kind: Type.Literal("published_menu"),
    menuId: normalizedTextSchema,
    maxQuantityPerLine: PositiveInteger,
  }),
]);
export type PointOfSaleCatalogScope = Static<
  typeof pointOfSaleCatalogScopeSchema
>;

const refundGovernanceSchema = StrictObject({
  kind: Type.Literal("approval_required"),
});

const afterSalePolicySchema = StrictObject({
  cancellationPolicyId: identityTextSchema,
  refundPolicyId: identityTextSchema,
  refundGovernance: refundGovernanceSchema,
});

const presentationPolicySchema = StrictObject({
  locale: identityTextSchema,
  merchantDisplayName: identityTextSchema,
  termsPolicyId: identityTextSchema,
  privacyPolicyId: identityTextSchema,
  supportContact: identityTextSchema,
});

const lifecycleTimestampSchema = Type.Codec(
  Type.Refine(
    normalizedTextSchema,
    isParsableTimestamp,
    parsableTimestampError,
  ),
)
  .Decode(toIsoTimestamp)
  .Encode(sameTimestamp);

const lifecycleSchema = Type.Union([
  Type.Refine(
    StrictObject({
      state: Type.Literal("draft"),
      createdAt: lifecycleTimestampSchema,
      updatedAt: lifecycleTimestampSchema,
    }),
    draftTimestampsInOrder,
    timestampOrderError,
  ),
  StrictObject({
    state: Type.Literal("published"),
    publishedAt: lifecycleTimestampSchema,
    publishedBy: identityTextSchema,
  }),
  Type.Refine(
    StrictObject({
      state: Type.Literal("retired"),
      publishedAt: lifecycleTimestampSchema,
      retiredAt: lifecycleTimestampSchema,
      retiredBy: identityTextSchema,
    }),
    retiredTimestampsInOrder,
    timestampOrderError,
  ),
]);

const pointOfSaleConfigurationSchema = Type.Refine(
  StrictObject({
    configurationId: normalizedTextSchema,
    organisationId: normalizedTextSchema,
    merchantId: Type.Unsafe<CommerceMerchantId>(normalizedTextSchema),
    pantryLocationId: normalizedTextSchema,
    salesChannelId: normalizedTextSchema,
    currency: currencyCodeTextSchema,
    supportedItems: Type.Array(pointOfSaleItemPolicySchema),
    catalogScope: Type.Optional(pointOfSaleCatalogScopeSchema),
    cashEnabled: Type.Optional(Type.Boolean()),
    quoteTtlSeconds: PositiveInteger,
    tax: storefrontTaxConfigurationSchema,
    pickupReadyLeadTimeSeconds: NonNegativeInteger,
    afterSalePolicy: afterSalePolicySchema,
    presentationPolicy: presentationPolicySchema,
    revision: PositiveInteger,
    lifecycle: lifecycleSchema,
  }),
  hasSellableCatalogScope,
  sellableCatalogScopeError,
);
export type PointOfSaleConfiguration = Static<
  typeof pointOfSaleConfigurationSchema
>;

function isParsableTimestamp(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

function parsableTimestampError(): string {
  return "must be a timestamp";
}

function toIsoTimestamp(value: string): string {
  return new Date(Date.parse(value)).toISOString();
}

function sameTimestamp(value: string): string {
  return value;
}

function draftTimestampsInOrder(
  lifecycle: Readonly<{ createdAt: string; updatedAt: string }>,
): boolean {
  return !(Date.parse(lifecycle.updatedAt) < Date.parse(lifecycle.createdAt));
}

function retiredTimestampsInOrder(
  lifecycle: Readonly<{ publishedAt: string; retiredAt: string }>,
): boolean {
  return !(Date.parse(lifecycle.retiredAt) < Date.parse(lifecycle.publishedAt));
}

function timestampOrderError(): string {
  return "lifecycle timestamps are out of order";
}

function hasSellableCatalogScope(
  configuration: Readonly<{
    supportedItems: readonly PointOfSaleItemPolicy[];
    catalogScope?: PointOfSaleCatalogScope;
  }>,
): boolean {
  return (
    configuration.catalogScope?.kind === "published_menu" ||
    configuration.supportedItems.length > 0
  );
}

function sellableCatalogScopeError(): string {
  return "supportedItems must list at least one item when catalogScope is supported_items";
}

export const parsePointOfSaleConfiguration = recordParser(
  pointOfSaleConfigurationSchema,
  "pointOfSaleConfiguration",
);
