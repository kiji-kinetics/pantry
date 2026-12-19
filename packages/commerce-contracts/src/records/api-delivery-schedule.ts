// The delivery schedule (Plan 190 phase 1). A shipping storefront keeps one
// policy for the days that it ships and the delivery dates that a buyer can
// choose. The policy is beside the storefront record, so a change does not
// end the sessions of the buyers who are in the shop.
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";

import { calendarDateSchema, deliverySlotSchema } from "./delivery-plan.ts";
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

/** The limits of a policy, for a form. */
export const COMMERCE_DELIVERY_SCHEDULE_LIMITS = {
  preparationDays: 14,
  daysAhead: 60,
  shipDayCapacity: 500,
} as const;

const deliverySchedulePolicySchema = ReadonlyStrictObject({
  /** `off`: the shop plans no ship day, and a buyer can ask for no date. */
  state: Type.Union([Type.Literal("off"), Type.Literal("on")]),
  /** The days between the order and the first day that it can ship. */
  preparationDays: Type.Integer({
    minimum: 0,
    maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.preparationDays,
  }),
  /** An order from this time on counts as one of the next day; null: never. */
  cutoff: Type.Union([clockTimeSchema, Type.Null()]),
  /**
   * The weekdays that the shop ships, 0 is Monday; null: each day that the
   * shop is open. A special day that closes the shop ships nothing.
   */
  shipWeekdays: Type.Union([
    ImmutableArray(Type.Integer({ minimum: 0, maximum: 6 }), {
      minItems: 1,
      maxItems: 7,
      uniqueItems: true,
    }),
    Type.Null(),
  ]),
  /** The last delivery date that a buyer can choose, counted from today. */
  daysAhead: Type.Integer({
    minimum: 1,
    maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.daysAhead,
  }),
  /** The orders that ship on one day; null: no limit. */
  shipDayCapacity: Type.Union([
    Type.Integer({
      minimum: 1,
      maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.shipDayCapacity,
    }),
    Type.Null(),
  ]),
  /** Whether a buyer can also choose a time slot of the carrier. */
  timeSlots: Type.Boolean(),
});
export type CommerceDeliverySchedulePolicyV1 = Static<
  typeof deliverySchedulePolicySchema
>;

/** The policy of a storefront that never set one. */
export const COMMERCE_DELIVERY_SCHEDULE_DEFAULT: CommerceDeliverySchedulePolicyV1 =
  {
    state: "off",
    preparationDays: 1,
    cutoff: "12:00",
    shipWeekdays: null,
    daysAhead: 30,
    shipDayCapacity: null,
    timeSlots: true,
  };

/** The policy of a storefront, for its merchant. Revision 0: never set. */
const commerceStorefrontDeliveryScheduleV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.storefront-delivery-schedule.v1"),
  merchantId: text,
  storefrontId: text,
  revision: NonNegativeInteger,
  policy: deliverySchedulePolicySchema,
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceStorefrontDeliveryScheduleV1 = Static<
  typeof commerceStorefrontDeliveryScheduleV1Schema
>;

/** The body of `PUT .../storefronts/:storefrontId/delivery-schedule`. */
const setCommerceStorefrontDeliveryScheduleV1Schema = ReadonlyStrictObject({
  /** The revision that the policy was read at; a stale one is refused. */
  expectedRevision: NonNegativeInteger,
  policy: deliverySchedulePolicySchema,
});
export type SetCommerceStorefrontDeliveryScheduleV1 = Static<
  typeof setCommerceStorefrontDeliveryScheduleV1Schema
>;

const commerceStorefrontDeliveryScheduleChangeV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal(
      "commerce.storefront-delivery-schedule-change.v1",
    ),
    outcome: Type.Literal("set"),
    deliverySchedule: commerceStorefrontDeliveryScheduleV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal(
      "commerce.storefront-delivery-schedule-change.v1",
    ),
    outcome: Type.Literal("stale"),
    actualRevision: Type.Union([PositiveInteger, Type.Literal(0)]),
  }),
]);
export type CommerceStorefrontDeliveryScheduleChangeV1 = Static<
  typeof commerceStorefrontDeliveryScheduleChangeV1Schema
>;

/**
 * The delivery dates that a buyer can choose for one carrier service,
 * `GET .../delivery-dates`. `no_dates`: the service takes no date, such as a
 * parcel to another country.
 */
const commerceDeliveryDatesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.delivery-dates.v1"),
  state: Type.Union([
    Type.Literal("off"),
    Type.Literal("no_dates"),
    Type.Literal("open"),
  ]),
  /** The delivery with no chosen date; null: `off`, or each ship day is full. */
  soonest: Type.Union([
    ReadonlyStrictObject({
      shipOn: calendarDateSchema,
      /** The last day that the carrier needs. */
      deliveredBy: calendarDateSchema,
    }),
    Type.Null(),
  ]),
  /** The slots of the service; empty when the shop offers none. */
  slots: ImmutableArray(deliverySlotSchema),
  days: ImmutableArray(
    ReadonlyStrictObject({
      date: calendarDateSchema,
      /** `full`: the ship day of this date has the orders that it takes. */
      state: Type.Union([Type.Literal("open"), Type.Literal("full")]),
    }),
  ),
});
export type CommerceDeliveryDatesV1 = Static<
  typeof commerceDeliveryDatesV1Schema
>;

export const parseCommerceDeliverySchedulePolicyV1 = wireRecordParser(
  deliverySchedulePolicySchema,
);
export const parseCommerceStorefrontDeliveryScheduleV1 = wireRecordParser(
  commerceStorefrontDeliveryScheduleV1Schema,
);
export const parseSetCommerceStorefrontDeliveryScheduleV1 = wireRecordParser(
  setCommerceStorefrontDeliveryScheduleV1Schema,
);
export const parseCommerceStorefrontDeliveryScheduleChangeV1 = wireRecordParser(
  commerceStorefrontDeliveryScheduleChangeV1Schema,
);
export const parseCommerceDeliveryDatesV1 = wireRecordParser(
  commerceDeliveryDatesV1Schema,
);
