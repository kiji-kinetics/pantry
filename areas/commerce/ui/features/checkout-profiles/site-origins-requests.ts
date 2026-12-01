import { isRecord } from "@kiji-kinetics/std";
import {
  parseCommerceStorefrontSiteOriginsV1,
  type CommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";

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

function errorCode(error: unknown): string | null {
  return error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
    ? error.details.error
    : null;
}

/** Whether another person changed the list after this page read it. */
export function isStaleSiteOrigins(error: unknown): boolean {
  return errorCode(error) === "site_origins_stale";
}

export function siteOriginsErrorMessage(error: unknown): string {
  switch (errorCode(error)) {
    case "site_origins_stale":
      return "Another person changed the list. Read it again.";
    case "site_origins_invalid":
      return "The shop refused this list. Check the form of each site.";
    case "storefront_not_found":
      return "This storefront is no longer listed.";
    case "organisation_role_insufficient":
      return "Only an owner or an admin can change the sites.";
    case "commerce_binding_missing":
      return "This workspace has no shop yet.";
    default:
      return "Pantry could not reach the shop. Try again.";
  }
}
