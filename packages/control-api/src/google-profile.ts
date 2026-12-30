import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { NonNegativeInteger } from "@kiji-kinetics/contract-schema";
import {
  shopMinuteText,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";

const strict = { additionalProperties: false } as const;

const dayHoursSchema = Type.Array(
  Type.Object(
    {
      opens: Type.String(),
      closes: Type.String(),
    },
    strict,
  ),
);
export type GoogleProfileDayHours = Static<typeof dayHoursSchema>;

const weekHoursSchema = Type.Object(
  {
    mon: dayHoursSchema,
    tue: dayHoursSchema,
    wed: dayHoursSchema,
    thu: dayHoursSchema,
    fri: dayHoursSchema,
    sat: dayHoursSchema,
    sun: dayHoursSchema,
  },
  strict,
);
export type GoogleProfileWeekHours = Static<typeof weekHoursSchema>;

const daySchema = Type.Union([
  Type.Literal("mon"),
  Type.Literal("tue"),
  Type.Literal("wed"),
  Type.Literal("thu"),
  Type.Literal("fri"),
  Type.Literal("sat"),
  Type.Literal("sun"),
]);

const specialDaySchema = Type.Object(
  {
    date: Type.String(),
    closed: Type.Boolean(),
    opens: Type.Union([Type.String(), Type.Null()]),
    closes: Type.Union([Type.String(), Type.Null()]),
  },
  strict,
);
export type GoogleProfileSpecialDay = Static<typeof specialDaySchema>;

export function weekOfShopHours(hours: ShopHours): GoogleProfileWeekHours {
  const day = (index: number): GoogleProfileDayHours => {
    const hoursOfDay = hours.week[index];
    return hoursOfDay === undefined || hoursOfDay.closed
      ? []
      : [
          {
            opens: shopMinuteText(hoursOfDay.opensAtMinute),
            closes: shopMinuteText(hoursOfDay.closesAtMinute),
          },
        ];
  };
  return {
    mon: day(0),
    tue: day(1),
    wed: day(2),
    thu: day(3),
    fri: day(4),
    sat: day(5),
    sun: day(6),
  };
}

export function specialDaysOfShop(
  hours: ShopHours,
  from: string,
): readonly GoogleProfileSpecialDay[] {
  return hours.specialDays
    .filter((day) => day.date >= from)
    .map((day) =>
      day.closed
        ? { date: day.date, closed: true, opens: null, closes: null }
        : {
            date: day.date,
            closed: false,
            opens: shopMinuteText(day.opensAtMinute),
            closes: shopMinuteText(day.closesAtMinute),
          },
    );
}

const differenceSchema = Type.Union([
  Type.Object(
    {
      field: Type.Literal("name"),
      pantry: Type.String(),
      google: Type.String(),
    },
    strict,
  ),
  Type.Object(
    {
      field: Type.Literal("hours"),
      day: daySchema,
      pantry: dayHoursSchema,
      google: dayHoursSchema,
    },
    strict,
  ),
  Type.Object(
    {
      field: Type.Literal("order_link"),
      pantry: Type.String(),
      google: Type.Array(Type.String()),
    },
    strict,
  ),
  Type.Object(
    {
      field: Type.Literal("special_day"),
      date: Type.String(),
      pantry: Type.Union([specialDaySchema, Type.Null()]),
      google: Type.Union([specialDaySchema, Type.Null()]),
    },
    strict,
  ),
]);
export type GoogleProfileDifference = Static<typeof differenceSchema>;

const stateSchema = Type.Union([
  Type.Literal("not_configured"),
  Type.Literal("not_connected"),
  Type.Literal("waiting_for_google"),
  Type.Literal("reconnect"),
  Type.Literal("choose_location"),
  Type.Literal("connected"),
]);
export type GoogleProfileState = Static<typeof stateSchema>;

const locationSchema = Type.Object(
  {
    location: Type.String(),
    title: Type.String(),
    address: Type.Union([Type.String(), Type.Null()]),
  },
  strict,
);

const profileSchema = Type.Object(
  {
    location: Type.String(),
    title: Type.String(),
    websiteUri: Type.Union([Type.String(), Type.Null()]),
    mapsUri: Type.Union([Type.String(), Type.Null()]),
    hours: Type.Union([weekHoursSchema, Type.Null()]),
    orderLinks: Type.Array(Type.String()),
    specialDays: Type.Array(specialDaySchema),
  },
  strict,
);
export type GoogleProfileSnapshot = Static<typeof profileSchema>;

const savedSchema = Type.Object(
  {
    locations: Type.Array(locationSchema),
    profile: Type.Union([profileSchema, Type.Null()]),
  },
  strict,
);
export type GoogleProfileSaved = Static<typeof savedSchema>;

export function parseGoogleProfileSaved(
  value: unknown,
): GoogleProfileSaved | null {
  return Value.Check(savedSchema, value) ? value : null;
}

const pageSchema = Type.Object(
  {
    ok: Type.Literal(true),
    state: stateSchema,
    canManage: Type.Boolean(),
    pantry: Type.Object(
      {
        name: Type.String(),
        hours: Type.Union([weekHoursSchema, Type.Null()]),
        timeZone: Type.Union([Type.String(), Type.Null()]),
        specialDays: Type.Array(specialDaySchema),
        orderPageUrl: Type.Union([Type.String(), Type.Null()]),
      },
      strict,
    ),
    account: Type.Union([Type.String(), Type.Null()]),
    locations: Type.Array(locationSchema),
    profile: Type.Union([profileSchema, Type.Null()]),
    differences: Type.Array(differenceSchema),
    readAt: Type.Union([NonNegativeInteger, Type.Null()]),
    stale: Type.Boolean(),
  },
  strict,
);
export type GoogleProfilePage = Static<typeof pageSchema>;

export function parseGoogleProfilePage(value: unknown): GoogleProfilePage {
  if (!Value.Check(pageSchema, value))
    throw new Error("Google profile page response invalid");
  return value;
}
