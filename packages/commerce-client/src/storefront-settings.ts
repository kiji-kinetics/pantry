// The settings of a storefront that the admin client reads and sets beside the
// storefront record: its shop name and its sites (Plan 40B and Plan 98).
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

import { decodeRecord } from "./entity-plane/record-decoding.ts";
import { requireText } from "./wire-readers.ts";

export type {
  CommerceStorefrontShopNameChangeV1,
  CommerceStorefrontShopNameV1,
  CommerceStorefrontSiteOriginsChangeV1,
  CommerceStorefrontSiteOriginsV1,
  SetCommerceStorefrontSiteOriginsV1,
};

export function storefrontSettingPath(
  merchantId: string,
  storefrontId: string,
  setting: "shop-name" | "site-origins",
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
