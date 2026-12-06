// The settings of a storefront that the admin client reads and sets beside the
// storefront record: its shop name, its sites and its order-ahead policy
// (Plan 40B, Plan 98 and Plan 104).
import {
  parseCommerceStorefrontShopNameChangeV1,
  parseCommerceStorefrontShopNameV1,
  type CommerceStorefrontShopNameChangeV1,
  type CommerceStorefrontShopNameV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-names";
import {
  parseCommerceStorefrontSiteOriginsChangeV1,
  parseCommerceStorefrontSiteOriginsV1,
  type CommerceStorefrontSiteOriginsChangeV1,
  type CommerceStorefrontSiteOriginsV1,
  type SetCommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";

import {
  parseCommercePickupTimesV1,
  parseCommerceStorefrontPickupAheadChangeV1,
  parseCommerceStorefrontPickupAheadV1,
  type CommercePickupAheadPolicyV1,
  type CommercePickupTimesV1,
  type CommerceStorefrontPickupAheadChangeV1,
  type CommerceStorefrontPickupAheadV1,
  type SetCommerceStorefrontPickupAheadV1,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";

import { decodeRecord } from "./entity-plane/record-decoding.ts";
import { requireText } from "./wire-readers.ts";

export type {
  CommercePickupAheadPolicyV1,
  CommercePickupTimesV1,
  CommerceStorefrontPickupAheadChangeV1,
  CommerceStorefrontPickupAheadV1,
  SetCommerceStorefrontPickupAheadV1,
  CommerceStorefrontShopNameChangeV1,
  CommerceStorefrontShopNameV1,
  CommerceStorefrontSiteOriginsChangeV1,
  CommerceStorefrontSiteOriginsV1,
  SetCommerceStorefrontSiteOriginsV1,
};

export function storefrontSettingPath(
  merchantId: string,
  storefrontId: string,
  setting: "shop-name" | "site-origins" | "pickup-ahead",
): string {
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/storefronts/${encodeURIComponent(requireText(storefrontId, "storefrontId"))}/${setting}`;
}

export function parseStorefrontShopName(
  value: unknown,
): CommerceStorefrontShopNameV1 {
  return decodeRecord(parseCommerceStorefrontShopNameV1, value);
}

export function parseStorefrontShopNameChange(
  value: unknown,
): CommerceStorefrontShopNameChangeV1 {
  return decodeRecord(parseCommerceStorefrontShopNameChangeV1, value);
}

export function parseStorefrontSiteOrigins(
  value: unknown,
): CommerceStorefrontSiteOriginsV1 {
  return decodeRecord(parseCommerceStorefrontSiteOriginsV1, value);
}

export function parseStorefrontSiteOriginsChange(
  value: unknown,
): CommerceStorefrontSiteOriginsChangeV1 {
  return decodeRecord(parseCommerceStorefrontSiteOriginsChangeV1, value);
}

export function parseStorefrontPickupAhead(
  value: unknown,
): CommerceStorefrontPickupAheadV1 {
  return decodeRecord(parseCommerceStorefrontPickupAheadV1, value);
}

export function parseStorefrontPickupAheadChange(
  value: unknown,
): CommerceStorefrontPickupAheadChangeV1 {
  return decodeRecord(parseCommerceStorefrontPickupAheadChangeV1, value);
}

export function parsePickupTimes(value: unknown): CommercePickupTimesV1 {
  return decodeRecord(parseCommercePickupTimesV1, value);
}
