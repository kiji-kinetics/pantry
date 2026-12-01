// The sites of a storefront (Plan 98): the origins that may embed its payment
// frame and send buyer requests from a browser. The list is beside the
// storefront record, so a change does not end the sessions of the buyers who
// are in the shop.
import {
  parseCommerceStorefrontSiteOriginsV1,
  type CommerceStorefrontSiteOriginsChangeV1,
  type CommerceStorefrontSiteOriginsV1,
  type SetCommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";

import type { CommerceDatabase } from "./database.ts";

type SiteOriginRow = Readonly<{
  revision: number;
  siteOriginsJson: string;
  updatedAt: string;
}>;

export function readSiteOrigins(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
): CommerceStorefrontSiteOriginsV1 {
  const row = database
    .prepare(
      `SELECT revision, site_origins_json AS siteOriginsJson,
              updated_at AS updatedAt
       FROM storefront_site_origin
       WHERE merchant_id = ? AND storefront_id = ?`,
    )
    .get<SiteOriginRow>(merchantId, storefrontId);
  const read = parseCommerceStorefrontSiteOriginsV1({
    schemaVersion: "commerce.storefront-site-origins.v1",
    merchantId,
    storefrontId,
    revision: row?.revision ?? 0,
    siteOrigins: row === undefined ? [] : JSON.parse(row.siteOriginsJson),
    updatedAt: row?.updatedAt ?? null,
  });
  if (!read.ok) throw new Error("Stored site origins are not valid");
  return read.value;
}

/** The same list again writes nothing; a list read at an older revision is refused. */
export function setSiteOrigins(
  database: CommerceDatabase,
  merchantId: string,
  storefrontId: string,
  input: SetCommerceStorefrontSiteOriginsV1,
  now: string,
): CommerceStorefrontSiteOriginsChangeV1 {
  const answer = (
    siteOrigins: CommerceStorefrontSiteOriginsV1,
  ): CommerceStorefrontSiteOriginsChangeV1 => ({
    schemaVersion: "commerce.storefront-site-origins-change.v1",
    outcome: "set",
    siteOrigins,
  });
  const current = readSiteOrigins(database, merchantId, storefrontId);
  if (JSON.stringify(current.siteOrigins) === JSON.stringify(input.siteOrigins))
    return answer(current);
  if (current.revision !== input.expectedRevision)
    return {
      schemaVersion: "commerce.storefront-site-origins-change.v1",
      outcome: "stale",
      actualRevision: current.revision,
    };
  database
    .prepare(
      `INSERT INTO storefront_site_origin (
         merchant_id, storefront_id, revision, site_origins_json, updated_at
       ) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (merchant_id, storefront_id) DO UPDATE SET
         revision = excluded.revision,
         site_origins_json = excluded.site_origins_json,
         updated_at = excluded.updated_at`,
    )
    .run(
      merchantId,
      storefrontId,
      current.revision + 1,
      JSON.stringify(input.siteOrigins),
      now,
    );
  return answer(readSiteOrigins(database, merchantId, storefrontId));
}
