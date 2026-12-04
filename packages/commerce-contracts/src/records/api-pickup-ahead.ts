// Order ahead (Plan 104). A pickup storefront keeps one policy for a pickup
// time that the buyer chooses: how far ahead, the length of a slot, the orders
// that a slot takes, and the time when the orders for the next day close. The
// policy is beside the storefront record, so a change does not end the
// sessions of the buyers who are in the shop.
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

const text = normalizedTextSchema;

/** The last day that a buyer can choose, counted from today. */
export const COMMERCE_PICKUP_AHEAD_DAY_LIMIT = 14;
/** The most orders that one slot can take. */
export const COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT = 500;
/** The slot lengths that a policy can have, for a select. */
export const COMMERCE_PICKUP_AHEAD_SLOT_MINUTES: readonly CommercePickupAheadPolicyV1["slotMinutes"][] =
  [5, 10, 15, 20, 30, 60];

/** A time of the day on the shop's clock, `18:00`. */
const clockTimeSchema = Type.String({
  pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
});

const pickupAheadPolicySchema = ReadonlyStrictObject({
  /** `off`: the order page offers no time, and the lead time is the only rule. */
  state: Type.Union([Type.Literal("off"), Type.Literal("on")]),
  /** 0: only today. */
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
  /** The orders that one slot takes; null: no limit. */
  slotCapacity: Type.Union([
    Type.Integer({
      minimum: 1,
      maximum: COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT,
    }),
    Type.Null(),
  ]),
  /**
   * The orders for a later day close at this time on the day before; null:
   * they stay open.
   */
  cutoff: Type.Union([clockTimeSchema, Type.Null()]),
  /** Until this instant the shop takes no order for a chosen time. */
  pausedUntil: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommercePickupAheadPolicyV1 = Static<
  typeof pickupAheadPolicySchema
>;

/** The policy of a storefront that never set one. */
export const COMMERCE_PICKUP_AHEAD_DEFAULT: CommercePickupAheadPolicyV1 = {
  state: "off",
  daysAhead: 2,
  slotMinutes: 15,
  slotCapacity: null,
  cutoff: "18:00",
  pausedUntil: null,
};

/** The policy of a storefront, for its merchant. Revision 0: never set. */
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

/** The body of `PUT .../storefronts/:storefrontId/pickup-ahead`. */
const setCommerceStorefrontPickupAheadV1Schema = ReadonlyStrictObject({
  /** The revision that the policy was read at; a stale one is refused. */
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
  /** `full`: the slot has the orders that it takes. */
  state: Type.Union([Type.Literal("open"), Type.Literal("full")]),
});

/**
 * The pickup times that a buyer can choose, `GET .../pickup-times`.
 * `unscheduled`: no menu of the shop has serving hours, so the shop has no
 * clock to offer a time on.
 */
const commercePickupTimesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.pickup-times.v1"),
  state: Type.Union([
    Type.Literal("off"),
    Type.Literal("paused"),
    Type.Literal("unscheduled"),
    Type.Literal("open"),
  ]),
  /** The IANA time zone of the days below; null when no time is offered. */
  timeZone: Type.Union([text, Type.Null()]),
  slotMinutes: PositiveInteger,
  days: ImmutableArray(
    ReadonlyStrictObject({
      /** The date on the shop's clock, `2026-12-05`. */
      date: Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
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
