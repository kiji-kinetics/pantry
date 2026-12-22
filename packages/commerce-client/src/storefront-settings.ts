// The settings that the admin client reads and sets beside the records: the
// shop name, the order-ahead policy and the delivery schedule of a storefront
// (Plans 40B, 104 and 190), and the location of the shop (Plan 170 phase 4).
import {
  parseCommerceStorefrontShopNameChangeV1,
  parseCommerceStorefrontShopNameV1,
  type CommerceStorefrontShopNameChangeV1,
  type CommerceStorefrontShopNameV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-names";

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

import {
  parseCommerceDeliveryDatesV1,
  parseCommerceStorefrontDeliveryScheduleChangeV1,
  parseCommerceStorefrontDeliveryScheduleV1,
  type CommerceDeliveryDatesV1,
  type CommerceDeliverySchedulePolicyV1,
  type CommerceStorefrontDeliveryScheduleChangeV1,
  type CommerceStorefrontDeliveryScheduleV1,
  type SetCommerceStorefrontDeliveryScheduleV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";

import {
  parseCommerceShopLocationChangeV1,
  parseCommerceShopLocationV1,
  type CommerceShopLocationChangeV1,
  type CommerceShopLocationV1,
  type SetCommerceShopLocationV1,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";

import { decodeRecord } from "./entity-plane/record-decoding.ts";
import { requireText } from "./wire-readers.ts";

export type {
  CommerceShopLocationChangeV1,
  CommerceShopLocationV1,
  SetCommerceShopLocationV1,
  ShopLocation,
  CommerceDeliveryDatesV1,
  CommerceDeliverySchedulePolicyV1,
  CommerceStorefrontDeliveryScheduleChangeV1,
  CommerceStorefrontDeliveryScheduleV1,
  SetCommerceStorefrontDeliveryScheduleV1,
  CommercePickupAheadPolicyV1,
  CommercePickupTimesV1,
  CommerceStorefrontPickupAheadChangeV1,
  CommerceStorefrontPickupAheadV1,
  SetCommerceStorefrontPickupAheadV1,
  CommerceStorefrontShopNameChangeV1,
  CommerceStorefrontShopNameV1,
};

export function storefrontSettingPath(
  merchantId: string,
  storefrontId: string,
  setting: "shop-name" | "pickup-ahead" | "delivery-schedule",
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

export function parseStorefrontDeliverySchedule(
  value: unknown,
): CommerceStorefrontDeliveryScheduleV1 {
  return decodeRecord(parseCommerceStorefrontDeliveryScheduleV1, value);
}

export function parseStorefrontDeliveryScheduleChange(
  value: unknown,
): CommerceStorefrontDeliveryScheduleChangeV1 {
  return decodeRecord(parseCommerceStorefrontDeliveryScheduleChangeV1, value);
}

export function parseDeliveryDates(value: unknown): CommerceDeliveryDatesV1 {
  return decodeRecord(parseCommerceDeliveryDatesV1, value);
}

export function parseShopLocation(value: unknown): CommerceShopLocationV1 {
  return decodeRecord(parseCommerceShopLocationV1, value);
}

export function parseShopLocationChange(
  value: unknown,
): CommerceShopLocationChangeV1 {
  return decodeRecord(parseCommerceShopLocationChangeV1, value);
}
