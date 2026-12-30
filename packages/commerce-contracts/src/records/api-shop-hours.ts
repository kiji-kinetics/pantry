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

export const shopOpeningSchema = ReadonlyStrictObject({
  date: shopDateSchema,
  minute: Type.Integer({ minimum: 0, maximum: 1439 }),
});

const commerceShopHoursV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-hours.v1"),
  merchantId: normalizedTextSchema,
  revision: NonNegativeInteger,
  hours: Type.Union([commerceShopHoursSchema, Type.Null()]),
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceShopHoursV1 = Static<typeof commerceShopHoursV1Schema>;

const setCommerceShopHoursV1Schema = ReadonlyStrictObject({
  hours: commerceShopHoursSchema,
});
export type SetCommerceShopHoursV1 = Static<
  typeof setCommerceShopHoursV1Schema
>;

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
