// The location of a shop (Plan 170 phase 4): where a buyer picks an order up.
// One merchant is one shop: one row, with its own revision. The location is
// public data of the shop. It is in no quote and no order: the page of a
// pickup order shows the location that the shop has now.
import {
  parseCommerceShopLocationV1,
  type CommerceShopLocationChangeV1,
  type CommerceShopLocationV1,
  type SetCommerceShopLocationV1,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";

import type { CommerceDatabase } from "./database.ts";
import { policyChange, readPolicy, writePolicy } from "./storefront-policy.ts";

export function readShopLocation(
  database: CommerceDatabase,
  merchantId: string,
): CommerceShopLocationV1 {
  const stored = readPolicy(database, "shop_location", { merchantId }, null);
  const read = parseCommerceShopLocationV1({
    schemaVersion: "commerce.shop-location.v1",
    merchantId,
    revision: stored.revision,
    location: stored.policy,
    updatedAt: stored.updatedAt,
  });
  if (!read.ok) throw new Error("Stored shop location is not valid");
  return read.value;
}

/** The location that a buyer's page shows; null: the shop gave none. */
export function shopLocationOf(
  database: CommerceDatabase,
  merchantId: string,
): ShopLocation | null {
  return readShopLocation(database, merchantId).location;
}

/**
 * Replaces the location, or removes it with null. The row stays after a
 * removal, so the revision still refuses a page that read an older location.
 */
export function setShopLocation(
  database: CommerceDatabase,
  merchantId: string,
  input: SetCommerceShopLocationV1,
  now: string,
): CommerceShopLocationChangeV1 {
  const schemaVersion = "commerce.shop-location-change.v1";
  const read = () => readShopLocation(database, merchantId);
  const current = read();
  const change = policyChange(
    writePolicy(
      database,
      "shop_location",
      { merchantId },
      { revision: current.revision, policy: current.location },
      { expectedRevision: input.expectedRevision, policy: input.location },
      now,
    ),
    current,
    read,
  );
  return change.outcome === "stale"
    ? { schemaVersion, ...change }
    : { schemaVersion, outcome: "set", shopLocation: change.stored };
}
