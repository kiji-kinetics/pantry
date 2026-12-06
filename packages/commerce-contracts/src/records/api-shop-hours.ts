// The opening hours of a shop (Plan 102), as the food service plugin keeps
// them for its merchant: Pantry saves the hours and sends them here, the
// buyer catalog carries them to the QR order page, and a buyer's pickup
// checkout outside them is refused (`shop_closed`). The shapes and the clock
// are in @kiji-kinetics/contract-schema/shop-hours, which Pantry reads too.
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import {
  parseShopHours,
  shopDateSchema,
  shopHoursSchema,
} from "@kiji-kinetics/contract-schema/shop-hours";
import { Type, type Static } from "typebox";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { ReadonlyStrictObject, wireRecordParser } from "./wire-objects.ts";

/**
 * Seven days with an opening before each closing, a time zone that exists,
 * and special days on real dates in their order (`parseShopHours`).
 */
export const commerceShopHoursSchema = Type.Refine(
  shopHoursSchema,
  holdsShopHoursRules,
  shopHoursError,
);

function holdsShopHoursRules(value: unknown): boolean {
  return parseShopHours(value) !== null;
}

function shopHoursError(): string {
  return "must be seven days with an opening before each closing, a known time zone and special days in date order";
}

/** The next opening of a closed shop, on the shop's clock. */
export const shopOpeningSchema = ReadonlyStrictObject({
  date: shopDateSchema,
  minute: Type.Integer({ minimum: 0, maximum: 1439 }),
});

/**
 * The hours of a merchant, with the special days from the shop's today on.
 * Revision 0 and null hours: nobody set them, and every pickup is taken.
 */
const commerceShopHoursV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-hours.v1"),
  merchantId: normalizedTextSchema,
  revision: NonNegativeInteger,
  hours: Type.Union([commerceShopHoursSchema, Type.Null()]),
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceShopHoursV1 = Static<typeof commerceShopHoursV1Schema>;

/** The body of `PUT …/food-service/shop-hours`: the hours replace the stored ones. */
const setCommerceShopHoursV1Schema = ReadonlyStrictObject({
  hours: commerceShopHoursSchema,
});
export type SetCommerceShopHoursV1 = Static<
  typeof setCommerceShopHoursV1Schema
>;

/** `unchanged`: the merchant had these hours already, and nothing was written. */
const commerceShopHoursChangeV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-hours-change.v1"),
  outcome: Type.Union([Type.Literal("set"), Type.Literal("unchanged")]),
  shopHours: ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.shop-hours.v1"),
    merchantId: normalizedTextSchema,
    revision: PositiveInteger,
    hours: commerceShopHoursSchema,
    updatedAt: utcTimestampSchema,
  }),
});
export type CommerceShopHoursChangeV1 = Static<
  typeof commerceShopHoursChangeV1Schema
>;

export const parseCommerceShopHoursV1 = wireRecordParser(
  commerceShopHoursV1Schema,
);
export const parseSetCommerceShopHoursV1 = wireRecordParser(
  setCommerceShopHoursV1Schema,
);
export const parseCommerceShopHoursChangeV1 = wireRecordParser(
  commerceShopHoursChangeV1Schema,
);
