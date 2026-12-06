// The opening hours of the shop (Plan 102). Pantry keeps the hours and sends
// them here, so that the QR order page shows them and a buyer's pickup
// checkout outside them is refused. One merchant is one shop: one row, with
// its own revision. A special day before the shop's today changes nothing
// that a buyer can still do, so the row keeps the special days from that
// date on.
import type {
  CommerceShopHoursChangeV1,
  CommerceShopHoursV1,
  SetCommerceShopHoursV1,
} from "@kiji-kinetics/commerce-client";
import {
  parseShopHours,
  shopHoursFrom,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";
import { canonicalJson, sameJson } from "@kiji-kinetics/std";

import type { CommerceDatabase } from "../../database.ts";

type ShopHoursRow = Readonly<{
  revision: number;
  hoursJson: string;
  updatedAt: string;
}>;

type StoredShopHours = Readonly<{
  revision: number;
  hours: ShopHours;
  updatedAt: string;
}>;

function readRow(
  database: CommerceDatabase,
  merchantId: string,
  now: string,
): StoredShopHours | undefined {
  const row = database
    .prepare(
      `SELECT revision, hours_json AS hoursJson, updated_at AS updatedAt
       FROM food_service_shop_hours WHERE merchant_id = ?`,
    )
    .get<ShopHoursRow>(merchantId);
  if (row === undefined) return undefined;
  const hours = parseShopHours(JSON.parse(row.hoursJson));
  // Only this module writes the row, after the same check.
  if (hours === null) throw new Error("The stored shop hours are not valid");
  return {
    revision: row.revision,
    hours: shopHoursFrom(hours, Date.parse(now)),
    updatedAt: row.updatedAt,
  };
}

/** The hours that hold now, or undefined when the shop never set any. */
export function shopHoursOf(
  database: CommerceDatabase,
  merchantId: string,
  now: string,
): ShopHours | undefined {
  return readRow(database, merchantId, now)?.hours;
}

export function readShopHours(
  database: CommerceDatabase,
  merchantId: string,
  now: string,
): CommerceShopHoursV1 {
  const stored = readRow(database, merchantId, now);
  return {
    schemaVersion: "commerce.shop-hours.v1",
    merchantId,
    revision: stored?.revision ?? 0,
    hours: stored?.hours ?? null,
    updatedAt: stored?.updatedAt ?? null,
  };
}

/**
 * Replaces the hours. The same hours again, from the shop's today on, write
 * nothing and answer `unchanged`; Pantry is the owner of the hours, so the
 * last set wins.
 */
export function setShopHours(
  database: CommerceDatabase,
  merchantId: string,
  input: SetCommerceShopHoursV1,
  now: string,
): CommerceShopHoursChangeV1 {
  const hours = shopHoursFrom(input.hours, Date.parse(now));
  const stored = readRow(database, merchantId, now);
  if (stored !== undefined && sameJson(stored.hours, hours))
    return {
      schemaVersion: "commerce.shop-hours-change.v1",
      outcome: "unchanged",
      shopHours: {
        schemaVersion: "commerce.shop-hours.v1",
        merchantId,
        ...stored,
      },
    };
  const revision = (stored?.revision ?? 0) + 1;
  database
    .prepare(
      `INSERT INTO food_service_shop_hours (
         merchant_id, revision, hours_json, updated_at
       ) VALUES (?, ?, ?, ?)
       ON CONFLICT (merchant_id) DO UPDATE SET
         revision = excluded.revision,
         hours_json = excluded.hours_json,
         updated_at = excluded.updated_at`,
    )
    .run(merchantId, revision, canonicalJson(hours), now);
  return {
    schemaVersion: "commerce.shop-hours-change.v1",
    outcome: "set",
    shopHours: {
      schemaVersion: "commerce.shop-hours.v1",
      merchantId,
      revision,
      hours,
      updatedAt: now,
    },
  };
}
