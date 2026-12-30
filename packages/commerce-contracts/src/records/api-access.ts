import { Type, type Static } from "typebox";
import { NonNegativeInteger } from "@kiji-kinetics/contract-schema";
import {
  ImmutableArray,
  ReadonlyOpenObject,
  wireRecordParser,
} from "./wire-objects.ts";

export const COMMERCE_API_SCOPES = [
  "catalog:read",
  "catalog:write",
  "inventory:read",
  "inventory:write",
  "orders:read",
  "orders:write",
  "customers:read",
  "customers:write",
  "discounts:read",
  "discounts:write",
  "stored_value:read",
  "stored_value:write",
  "settings:read",
  "settings:write",
  "events:read",
  "webhooks:write",
  "entity_plane:read",
  "entity_plane:write",
  "payments:record",
] as const;

const commerceApiScopeSchema = Type.Union(
  COMMERCE_API_SCOPES.map(scopeLiteral),
);
export type CommerceApiScope = (typeof COMMERCE_API_SCOPES)[number];

function scopeLiteral(scope: CommerceApiScope) {
  return Type.Literal(scope);
}

const commerceAppInstallationV1Schema = ReadonlyOpenObject({
  credentialId: Type.String(),
  appId: Type.String(),
  scopes: ImmutableArray(commerceApiScopeSchema),
  token: Type.String(),
});

export const parseCommerceAppInstallationV1Record = wireRecordParser(
  commerceAppInstallationV1Schema,
);

export type CredentialState = "active" | "revoked";

const commerceMerchantClosureV1Schema = ReadonlyOpenObject({
  schemaVersion: Type.Literal("commerce.merchant-closure.v1"),
  merchantId: Type.String(),
  closedAt: Type.String(),
  revokedCredentials: NonNegativeInteger,
  removedWebhookSubscriptions: NonNegativeInteger,
  square: Type.Union([
    Type.Literal("revoked"),
    Type.Literal("forgotten"),
    Type.Literal("none"),
  ]),
});
export type CommerceMerchantClosureV1 = Static<
  typeof commerceMerchantClosureV1Schema
>;

export const parseCommerceMerchantClosureV1Record = wireRecordParser(
  commerceMerchantClosureV1Schema,
);
