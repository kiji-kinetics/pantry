// The shop day of the food service plugin (Plan 110 phase 2): the paths and
// the readers that the admin client's shop day methods use.
import {
  parseCloseShopDayCommand as parseCloseShopDayCommandRecord,
  parseCommerceShopDayCloseV1,
  parseCommerceShopDayClosesV1,
  parseCommerceShopDayV1,
  type CloseShopDayCommand as apiCloseShopDayCommand,
  type CommerceShopDayCloseV1 as apiCommerceShopDayCloseV1,
  type CommerceShopDayClosesV1 as apiCommerceShopDayClosesV1,
  type CommerceShopDayV1 as apiCommerceShopDayV1,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-day";
import { decodeRecord } from "./entity-plane/record-decoding.ts";
import { requireText } from "./wire-readers.ts";

export type CloseShopDayCommand = apiCloseShopDayCommand;
export type CommerceShopDayV1 = apiCommerceShopDayV1;
export type CommerceShopDayCloseV1 = apiCommerceShopDayCloseV1;
export type CommerceShopDayClosesV1 = apiCommerceShopDayClosesV1;

/** Local dates `YYYY-MM-DD` of the shop, both included. */
export type ShopDayCloseListInput = Readonly<{ from: string; to: string }>;

function shopDaysPath(merchantId: string): string {
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/food-service/shop-days`;
}

export function closeShopDayPath(merchantId: string): string {
  return `${shopDaysPath(merchantId)}/close`;
}

export function openShopDayPath(merchantId: string): string {
  return `${shopDaysPath(merchantId)}/open`;
}

export function shopDayClosePath(merchantId: string, closeId: string): string {
  return `${shopDaysPath(merchantId)}/closes/${encodeURIComponent(requireText(closeId, "closeId"))}`;
}

export function shopDayClosesPath(
  merchantId: string,
  input: ShopDayCloseListInput,
): string {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return `${shopDaysPath(merchantId)}?${params.toString()}`;
}

export function parseCloseShopDayCommand(value: unknown): CloseShopDayCommand {
  return decodeRecord(parseCloseShopDayCommandRecord, value);
}

export function parseShopDay(value: unknown): CommerceShopDayV1 {
  return decodeRecord(parseCommerceShopDayV1, value);
}

export function parseShopDayClose(value: unknown): CommerceShopDayCloseV1 {
  return decodeRecord(parseCommerceShopDayCloseV1, value);
}

export function parseShopDayCloses(value: unknown): CommerceShopDayClosesV1 {
  return decodeRecord(parseCommerceShopDayClosesV1, value);
}
