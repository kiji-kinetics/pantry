import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { calendarDateSchema } from "./delivery-plan.ts";
import {
  clockTimeSchema,
  normalizedTextSchema,
  utcTimestampSchema,
} from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

export const COMMERCE_PICKUP_AHEAD_DAY_LIMIT = 14;
export const COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT = 500;
export const COMMERCE_PICKUP_AHEAD_SLOT_MINUTES: readonly CommercePickupAheadPolicyV1["slotMinutes"][] =
  [5, 10, 15, 20, 30, 60];

const pickupAheadPolicySchema = ReadonlyStrictObject({
  state: Type.Union([Type.Literal("off"), Type.Literal("on")]),
  daysAhead: Type.Integer({
    minimum: 0,
    maximum: COMMERCE_PICKUP_AHEAD_DAY_LIMIT,
  }),
  slotMinutes: Type.Union([
    Type.Literal(5),
    Type.Literal(10),
    Type.Literal(15),
    Type.Literal(20),
    Type.Literal(30),
    Type.Literal(60),
  ]),
  slotCapacity: Type.Union([
    Type.Integer({
      minimum: 1,
      maximum: COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT,
    }),
    Type.Null(),
  ]),
  cutoff: Type.Union([clockTimeSchema, Type.Null()]),
  pausedUntil: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommercePickupAheadPolicyV1 = Static<
  typeof pickupAheadPolicySchema
>;

export const COMMERCE_PICKUP_AHEAD_DEFAULT: CommercePickupAheadPolicyV1 = {
  state: "off",
  daysAhead: 2,
  slotMinutes: 15,
  slotCapacity: null,
  cutoff: "18:00",
  pausedUntil: null,
};

const commerceStorefrontPickupAheadV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.storefront-pickup-ahead.v1"),
  merchantId: text,
  storefrontId: text,
  revision: NonNegativeInteger,
  policy: pickupAheadPolicySchema,
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceStorefrontPickupAheadV1 = Static<
  typeof commerceStorefrontPickupAheadV1Schema
>;

const setCommerceStorefrontPickupAheadV1Schema = ReadonlyStrictObject({
  expectedRevision: NonNegativeInteger,
  policy: pickupAheadPolicySchema,
});
export type SetCommerceStorefrontPickupAheadV1 = Static<
  typeof setCommerceStorefrontPickupAheadV1Schema
>;

const commerceStorefrontPickupAheadChangeV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-pickup-ahead-change.v1"),
    outcome: Type.Literal("set"),
    pickupAhead: commerceStorefrontPickupAheadV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-pickup-ahead-change.v1"),
    outcome: Type.Literal("stale"),
    actualRevision: Type.Union([PositiveInteger, Type.Literal(0)]),
  }),
]);
export type CommerceStorefrontPickupAheadChangeV1 = Static<
  typeof commerceStorefrontPickupAheadChangeV1Schema
>;

const pickupTimeSlotSchema = ReadonlyStrictObject({
  at: utcTimestampSchema,
  state: Type.Union([Type.Literal("open"), Type.Literal("full")]),
});

const commercePickupTimesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.pickup-times.v1"),
  state: Type.Union([
    Type.Literal("off"),
    Type.Literal("paused"),
    Type.Literal("unscheduled"),
    Type.Literal("open"),
  ]),
  timeZone: Type.Union([text, Type.Null()]),
  slotMinutes: PositiveInteger,
  days: ImmutableArray(
    ReadonlyStrictObject({
      date: calendarDateSchema,
      slots: ImmutableArray(pickupTimeSlotSchema),
    }),
  ),
});
export type CommercePickupTimesV1 = Static<typeof commercePickupTimesV1Schema>;

export const parseCommercePickupAheadPolicyV1 = wireRecordParser(
  pickupAheadPolicySchema,
);
export const parseCommerceStorefrontPickupAheadV1 = wireRecordParser(
  commerceStorefrontPickupAheadV1Schema,
);
export const parseSetCommerceStorefrontPickupAheadV1 = wireRecordParser(
  setCommerceStorefrontPickupAheadV1Schema,
);
export const parseCommerceStorefrontPickupAheadChangeV1 = wireRecordParser(
  commerceStorefrontPickupAheadChangeV1Schema,
);
export const parseCommercePickupTimesV1 = wireRecordParser(
  commercePickupTimesV1Schema,
);
