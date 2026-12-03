import { isRecord } from "@kiji-kinetics/std";
import {
  parseCommerceStorefrontSiteOriginsV1,
  type CommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { shopErrorText, shopRefusalCode } from "../shop-errors";
import { checkoutText } from "./checkout-messages";

function siteOriginsPath(organisationId: string, storefrontId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/storefronts/${encodeURIComponent(storefrontId)}/site-origins`;
}

/** The sites that may show a storefront's checkout, with their revision. */
export async function readSiteOrigins(
  organisationId: string,
  storefrontId: string,
): Promise<CommerceStorefrontSiteOriginsV1> {
  return siteOrigins(
    await controlRead(siteOriginsPath(organisationId, storefrontId)),
  );
}

/** Replaces the whole list at the revision that the page read. */
export async function saveSiteOrigins(
  organisationId: string,
  storefrontId: string,
  expectedRevision: number,
  sites: readonly string[],
  idempotencyKey: string,
): Promise<CommerceStorefrontSiteOriginsV1> {
  return siteOrigins(
    await controlMutation(
      siteOriginsPath(organisationId, storefrontId),
      "PUT",
      { expectedRevision, siteOrigins: sites },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

function siteOrigins(raw: unknown): CommerceStorefrontSiteOriginsV1 {
  const parsed = parseCommerceStorefrontSiteOriginsV1(
    isRecord(raw) ? raw.siteOrigins : undefined,
  );
  if (!parsed.ok)
    throw new Error("The server returned an unexpected response.");
  return parsed.value;
}

/** Whether another person changed the list after this page read it. */
export function isStaleSiteOrigins(error: unknown): boolean {
  return shopRefusalCode(error) === "site_origins_stale";
}

export function siteOriginsErrorMessage(error: unknown): string {
  const messages = checkoutText().sites.errors;
  const code = shopRefusalCode(error);
  switch (code) {
    case "site_origins_stale":
    case "site_origins_invalid":
    case "storefront_not_found":
    case "organisation_role_insufficient":
      return messages[code];
    case "commerce_binding_missing":
      return shopErrorText().noShop;
    default:
      return shopErrorText().unreachable;
  }
}
