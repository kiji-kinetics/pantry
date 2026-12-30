import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";
import {
  commerceMerchantIdSchema,
  organisationIdSchema,
  resourceIdSchema,
} from "./identifiers.ts";
import { moneySchema } from "./money.ts";
import { commerceTimestampSchema } from "./provenance.ts";

const supplierPayableAllocationSchema = OpenObject({
  inFlight: moneySchema,
  settled: moneySchema,
});

const supplierPayableLifecycleSchema = Type.Union([
  Type.Literal("draft"),
  Type.Literal("approved"),
  Type.Literal("partially_paid"),
  Type.Literal("paid"),
  Type.Literal("void"),
]);

const supplierPayableSchema = OpenObject({
  payableId: resourceIdSchema,
  organisationId: organisationIdSchema,
  merchantId: commerceMerchantIdSchema,
  supplierId: resourceIdSchema,
  purchaseRequestId: resourceIdSchema,
  paymentReference: Type.String(),
  evidenceReference: Type.String(),
  grossAmount: moneySchema,
  dueDate: commerceTimestampSchema,
  revision: SafeInteger,
  allocation: supplierPayableAllocationSchema,
  lifecycle: supplierPayableLifecycleSchema,
});
export type SupplierPayable = Static<typeof supplierPayableSchema>;
