// The location of a shop (Plan 170 phase 4): where a buyer picks an order up.
// One merchant is one shop, as for its opening hours. The address is text
// that the shop writes for buyers: the order page shows it, and the map
// searches for it. A shop gives a position only when the map puts the pin of
// its address in the wrong place; then the map shows the position.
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

/** Characters are Unicode code points, as a person counts them. */
export const SHOP_ADDRESS_MAX_CHARACTERS = 200;
export const SHOP_ADDRESS_MAX_LINES = 4;
/** The decimal places that a stored coordinate keeps: about 11 cm. */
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
  /** The address as the shop writes it for buyers, with its line breaks. */
  address: Type.Refine(
    Type.String(),
    isWrittenText.bind(undefined, ADDRESS_RULE),
    addressError,
  ),
  /** Where the pin is; null: the map finds the address. */
  position: Type.Union([shopPositionSchema, Type.Null()]),
});
export type ShopLocation = Static<typeof shopLocationSchema>;

const text = normalizedTextSchema;
const storedLocationSchema = Type.Union([shopLocationSchema, Type.Null()]);

/** The location of a merchant. Revision 0: never set. Null: the shop gave none. */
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

/** The body of `PUT .../shop-location`. `location: null` removes the location. */
const setCommerceShopLocationV1Schema = ReadonlyStrictObject({
  /** The revision that the location was read at; a stale one is refused. */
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

/**
 * What is wrong with a location that a shop sent. `field` is `address`,
 * `position`, `position.latitude` or `position.longitude`, or the key that a
 * location does not have (`unknown_field`). In the body of a change it can
 * also be `expectedRevision`, `location` or `body`.
 */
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

/** The first key that a record must not have. */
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
  // The sum gives zero its plus sign, so JSON keeps the stored number.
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

/**
 * The location that the engine stores for what a shop sent, or the first
 * field that is wrong: the address in its stored form, and each coordinate
 * with six decimal places. Null stays null.
 */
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

/**
 * The change that a `PUT .../shop-location` body asks for, with the location
 * as the engine stores it, or the first wrong field. A form or a tool calls
 * it before it sends the body, so both use the same limits.
 */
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
  // The schema has the last word on what the engine stores.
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
