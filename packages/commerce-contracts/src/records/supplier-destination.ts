import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";
import { resourceIdSchema } from "./identifiers.ts";
import { commerceTimestampSchema } from "./provenance.ts";

const supplierDestinationRailSchema = Type.Union([
  OpenObject({ kind: Type.Literal("gmo_aozora_domestic") }),
  OpenObject({
    kind: Type.Literal("wise_recipient"),
    providerRecipientId: resourceIdSchema,
    detailsFingerprint: Type.String(),
  }),
]);
export type SupplierDestinationRail = Static<
  typeof supplierDestinationRailSchema
>;

const supplierDestinationStateSchema = Type.Union([
  OpenObject({ kind: Type.Literal("draft"), proposedBy: resourceIdSchema }),
  OpenObject({
    kind: Type.Literal("verified"),
    proposedBy: resourceIdSchema,
    verifiedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("active"),
    proposedBy: resourceIdSchema,
    activatedBy: resourceIdSchema,
    activatedAt: commerceTimestampSchema,
  }),
  OpenObject({
    kind: Type.Literal("retired"),
    retiredAt: commerceTimestampSchema,
  }),
]);
export type SupplierDestinationState = Static<
  typeof supplierDestinationStateSchema
>;

const supplierDestinationRevisionSchema = OpenObject({
  revisionId: resourceIdSchema,
  destinationId: resourceIdSchema,
  supplierId: resourceIdSchema,
  rail: supplierDestinationRailSchema,
  maskedSummary: Type.String(),
  configurationRef: resourceIdSchema,
  revision: SafeInteger,
  state: supplierDestinationStateSchema,
});
export type SupplierDestinationRevision = Static<
  typeof supplierDestinationRevisionSchema
>;
