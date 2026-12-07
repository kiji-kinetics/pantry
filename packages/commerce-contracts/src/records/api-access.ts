// Plan 78 step 2: the API scopes of an app installation, and the app
// installation that packages/commerce-client reads in
// src/admin-client.ts. `pnpm lint:commerce-spec` reads the scope list here.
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
  // Gift cards and store credit (Plan 76 phase 8).
  "stored_value:read",
  "stored_value:write",
  "settings:read",
  "settings:write",
  "events:read",
  "webhooks:write",
  "entity_plane:read",
  "entity_plane:write",
  // Records provider results (captures, disputes, payment resolutions) that
  // Commerce does not check with the provider.
  "payments:record",
] as const;

const commerceApiScopeSchema = Type.Union(
  COMMERCE_API_SCOPES.map(scopeLiteral),
);
export type CommerceApiScope = (typeof COMMERCE_API_SCOPES)[number];

function scopeLiteral(scope: CommerceApiScope) {
  return Type.Literal(scope);
}

/** `parseAppInstallation`: the token of one app on one merchant. */
const commerceAppInstallationV1Schema = ReadonlyOpenObject({
  credentialId: Type.String(),
  appId: Type.String(),
  scopes: ImmutableArray(commerceApiScopeSchema),
  token: Type.String(),
});

export const parseCommerceAppInstallationV1Record = wireRecordParser(
  commerceAppInstallationV1Schema,
);

/**
 * The lifecycle of an app installation (Refactor 15, refactor 11): `active`,
 * then `revoked` when the operator uninstalls the app or the merchant closes.
 */
export type CredentialState = "active" | "revoked";

/**
 * What a merchant's closure ended (Refactor 15, refactor 11): every
 * credential, every outbound webhook subscription and the provider links.
 * A repeated closure answers the first one.
 */
const commerceMerchantClosureV1Schema = ReadonlyOpenObject({
  schemaVersion: Type.Literal("commerce.merchant-closure.v1"),
  merchantId: Type.String(),
  closedAt: Type.String(),
  revokedCredentials: NonNegativeInteger,
  removedWebhookSubscriptions: NonNegativeInteger,
  removedStripeAccounts: NonNegativeInteger,
  /** `revoked` at Square, `forgotten` here only, or `none`. */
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
