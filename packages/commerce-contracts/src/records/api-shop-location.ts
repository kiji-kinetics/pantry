import { NonNegativeInteger } from "@kiji-kinetics/contract-schema";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";

import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import { ReadonlyStrictObject, wireRecordParser } from "./wire-objects.ts";
import {
  isWrittenText,
  normalizeWrittenText,
  writtenTextProblem,
  type WrittenTextReason,
  type WrittenTextRule,
} from "./written-text.ts";

export const SHOP_ADDRESS_MAX_CHARACTERS = 200;
export const SHOP_ADDRESS_MAX_LINES = 4;
const SHOP_POSITION_DECIMALS = 6;

const ADDRESS_RULE: WrittenTextRule = {
  maxCharacters: SHOP_ADDRESS_MAX_CHARACTERS,
  maxLines: SHOP_ADDRESS_MAX_LINES,
};
const LATITUDE_LIMIT = 90;
const LONGITUDE_LIMIT = 180;

function addressError(): string {
  return `must be text of 1 to ${SHOP_ADDRESS_MAX_CHARACTERS} characters and at most ${SHOP_ADDRESS_MAX_LINES} lines`;
}

const shopPositionSchema = ReadonlyStrictObject({
  latitude: Type.Number({ minimum: -LATITUDE_LIMIT, maximum: LATITUDE_LIMIT }),
  longitude: Type.Number({
    minimum: -LONGITUDE_LIMIT,
    maximum: LONGITUDE_LIMIT,
  }),
});

export const shopLocationSchema = ReadonlyStrictObject({
  address: Type.Refine(
    Type.String(),
    isWrittenText.bind(undefined, ADDRESS_RULE),
    addressError,
  ),
  position: Type.Union([shopPositionSchema, Type.Null()]),
});
export type ShopLocation = Static<typeof shopLocationSchema>;

const text = normalizedTextSchema;
const storedLocationSchema = Type.Union([shopLocationSchema, Type.Null()]);

const commerceShopLocationV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.shop-location.v1"),
  merchantId: text,
  revision: NonNegativeInteger,
  location: storedLocationSchema,
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceShopLocationV1 = Static<
  typeof commerceShopLocationV1Schema
>;

const setCommerceShopLocationV1Schema = ReadonlyStrictObject({
  expectedRevision: NonNegativeInteger,
  location: storedLocationSchema,
});
export type SetCommerceShopLocationV1 = Static<
  typeof setCommerceShopLocationV1Schema
>;

const commerceShopLocationChangeV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.shop-location-change.v1"),
    outcome: Type.Literal("set"),
    shopLocation: commerceShopLocationV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.shop-location-change.v1"),
    outcome: Type.Literal("stale"),
    actualRevision: NonNegativeInteger,
  }),
]);
export type CommerceShopLocationChangeV1 = Static<
  typeof commerceShopLocationChangeV1Schema
>;

type ShopLocationProblem = Readonly<{
  field: string;
  reason:
    "invalid" | "empty" | "unknown_field" | "out_of_range" | WrittenTextReason;
}>;

type ShopLocationResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; error: ShopLocationProblem }>;

function refused(
  field: string,
  reason: ShopLocationProblem["reason"] = "invalid",
): Readonly<{ ok: false; error: ShopLocationProblem }> {
  return { ok: false, error: { field, reason } };
}

function unknownKey(
  record: Readonly<Record<string, unknown>>,
  known: readonly string[],
): string | undefined {
  return Object.keys(record).find((key) => !known.includes(key));
}

function storedCoordinate(
  raw: unknown,
  limit: number,
  field: string,
): ShopLocationResult<number> {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return refused(field);
  if (Math.abs(raw) > limit) return refused(field, "out_of_range");
  const scale = 10 ** SHOP_POSITION_DECIMALS;
  return { ok: true, value: Math.round(raw * scale) / scale + 0 };
}

function storedPosition(
  raw: unknown,
): ShopLocationResult<ShopLocation["position"]> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (!isRecord(raw)) return refused("position");
  const extra = unknownKey(raw, ["latitude", "longitude"]);
  if (extra !== undefined) return refused(`position.${extra}`, "unknown_field");
  const latitude = storedCoordinate(
    raw.latitude,
    LATITUDE_LIMIT,
    "position.latitude",
  );
  if (!latitude.ok) return latitude;
  const longitude = storedCoordinate(
    raw.longitude,
    LONGITUDE_LIMIT,
    "position.longitude",
  );
  return longitude.ok
    ? {
        ok: true,
        value: { latitude: latitude.value, longitude: longitude.value },
      }
    : longitude;
}

function normalizeShopLocation(
  raw: unknown,
): ShopLocationResult<ShopLocation | null> {
  if (raw === null) return { ok: true, value: null };
  if (!isRecord(raw)) return refused("location");
  const extra = unknownKey(raw, ["address", "position"]);
  if (extra !== undefined) return refused(extra, "unknown_field");
  if (typeof raw.address !== "string") return refused("address");
  const address = normalizeWrittenText(raw.address);
  if (address === "") return refused("address", "empty");
  const problem = writtenTextProblem(address, ADDRESS_RULE);
  if (problem !== undefined) return refused("address", problem);
  const position = storedPosition(raw.position);
  return position.ok
    ? { ok: true, value: { address, position: position.value } }
    : position;
}

const checkSetCommerceShopLocationV1 = wireRecordParser(
  setCommerceShopLocationV1Schema,
);

export function parseSetCommerceShopLocationV1(
  raw: unknown,
): ShopLocationResult<SetCommerceShopLocationV1> {
  if (!isRecord(raw)) return refused("body");
  const extra = unknownKey(raw, ["expectedRevision", "location"]);
  if (extra !== undefined) return refused(extra, "unknown_field");
  const { expectedRevision } = raw;
  if (!isNonNegativeInteger(expectedRevision))
    return refused("expectedRevision");
  const location = normalizeShopLocation(raw.location);
  if (!location.ok) return location;
  const checked = checkSetCommerceShopLocationV1({
    expectedRevision,
    location: location.value,
  });
  return checked.ok ? checked : refused("location");
}

export const parseCommerceShopLocationV1 = wireRecordParser(
  commerceShopLocationV1Schema,
);
export const parseCommerceShopLocationChangeV1 = wireRecordParser(
  commerceShopLocationChangeV1Schema,
);
