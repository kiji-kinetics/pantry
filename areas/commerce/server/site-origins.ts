// The sites that may show a storefront's checkout and send its buyers'
// requests (Plan 98). The Checkout page, Sous Chef and an approved proposal
// read and replace the list here. The engine checks each origin and refuses a
// list that was read at an older revision.
import type {
  CommerceAdminClient,
  CommerceClientError,
} from "@kiji-kinetics/commerce-client";
import type { CommerceStorefrontSiteOriginsV1 } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import type { Result } from "@kiji-kinetics/kernel/result";

type SiteOriginsFailure =
  | Readonly<{ code: "site_origins_stale"; actualRevision: number }>
  | Readonly<{ code: "storefront_not_found" | "site_origins_invalid" }>
  | Readonly<{ code: "commerce_unavailable"; error: CommerceClientError }>;

export async function readSiteOrigins(
  client: Pick<CommerceAdminClient, "readStorefrontSiteOrigins">,
  merchantId: string,
  storefrontId: string,
): Promise<Result<CommerceStorefrontSiteOriginsV1, SiteOriginsFailure>> {
  const read = await client.readStorefrontSiteOrigins(merchantId, storefrontId);
  return read.ok ? read : { ok: false, error: siteOriginsFailure(read.error) };
}

/** Replaces the whole list at the revision that was read. */
export async function setSiteOrigins(
  client: Pick<CommerceAdminClient, "setStorefrontSiteOrigins">,
  merchantId: string,
  storefrontId: string,
  list: Readonly<{ expectedRevision: number; siteOrigins: readonly string[] }>,
): Promise<Result<CommerceStorefrontSiteOriginsV1, SiteOriginsFailure>> {
  const set = await client.setStorefrontSiteOrigins(
    merchantId,
    storefrontId,
    list,
  );
  if (!set.ok) return { ok: false, error: siteOriginsFailure(set.error) };
  return set.value.outcome === "set"
    ? { ok: true, value: set.value.siteOrigins }
    : {
        ok: false,
        error: {
          code: "site_origins_stale",
          actualRevision: set.value.actualRevision,
        },
      };
}

function siteOriginsFailure(error: CommerceClientError): SiteOriginsFailure {
  if (error.kind === "http" && error.status === 404)
    return { code: "storefront_not_found" };
  if (error.kind === "http" && error.status === 400)
    return { code: "site_origins_invalid" };
  return { code: "commerce_unavailable", error };
}
