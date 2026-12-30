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

export const COMMERCE_DELIVERY_SCHEDULE_LIMITS = {
  preparationDays: 14,
  daysAhead: 60,
  shipDayCapacity: 500,
} as const;

const deliverySchedulePolicySchema = ReadonlyStrictObject({
  state: Type.Union([Type.Literal("off"), Type.Literal("on")]),
  preparationDays: Type.Integer({
    minimum: 0,
    maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.preparationDays,
  }),
  cutoff: Type.Union([clockTimeSchema, Type.Null()]),
  shipWeekdays: Type.Union([
    ImmutableArray(Type.Integer({ minimum: 0, maximum: 6 }), {
      minItems: 1,
      maxItems: 7,
      uniqueItems: true,
    }),
    Type.Null(),
  ]),
  daysAhead: Type.Integer({
    minimum: 1,
    maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.daysAhead,
  }),
  shipDayCapacity: Type.Union([
    Type.Integer({
      minimum: 1,
      maximum: COMMERCE_DELIVERY_SCHEDULE_LIMITS.shipDayCapacity,
    }),
    Type.Null(),
  ]),
  timeSlots: Type.Boolean(),
});
export type CommerceDeliverySchedulePolicyV1 = Static<
  typeof deliverySchedulePolicySchema
>;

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

const setCommerceStorefrontDeliveryScheduleV1Schema = ReadonlyStrictObject({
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

const commerceDeliveryDatesV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.delivery-dates.v1"),
  state: Type.Union([
    Type.Literal("off"),
    Type.Literal("no_dates"),
    Type.Literal("open"),
  ]),
  soonest: Type.Union([
    ReadonlyStrictObject({
      shipOn: calendarDateSchema,
      deliveredBy: calendarDateSchema,
    }),
    Type.Null(),
  ]),
  slots: ImmutableArray(deliverySlotSchema),
  days: ImmutableArray(
    ReadonlyStrictObject({
      date: calendarDateSchema,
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
