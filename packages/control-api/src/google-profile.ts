import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { NonNegativeInteger } from "@kiji-kinetics/contract-schema";
import {
  shopMinuteText,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";

/**
 * The Google Maps section of the Menu Designer page (Plan 105): what the shop's
 * Google Business Profile shows, what Pantry has, and each difference.
 * Phase 1 reads only; nothing here changes the profile.
 */

const strict = { additionalProperties: false } as const;

/** The opening periods of one day on the shop's clock, in order. */
const dayHoursSchema = Type.Array(
  Type.Object(
    {
      /** `08:00`. */
      opens: Type.String(),
      /** `18:00`; `24:00` is the end of the day. */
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
/** An empty day is a closed day. */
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

/**
 * The hours of one date that differ from its weekday, such as a holiday:
 * Google's special hours, or a special day of the shop (Plan 102).
 */
const specialDaySchema = Type.Object(
  {
    /** `2026-12-31`. */
    date: Type.String(),
    closed: Type.Boolean(),
    opens: Type.Union([Type.String(), Type.Null()]),
    closes: Type.Union([Type.String(), Type.Null()]),
  },
  strict,
);
export type GoogleProfileSpecialDay = Static<typeof specialDaySchema>;

/*
 * Pantry's side of the comparison (Plan 102): the shop hours as Google
 * writes them. The Platform and the Portal demo use the same two functions.
 */
/** The opening hours of the shop as one week; Monday is the first day. */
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

/** The special days of the shop from a date on, as Google writes them. */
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
      /** The website and the order links of the profile; none has the page. */
      google: Type.Array(Type.String()),
    },
    strict,
  ),
  Type.Object(
    {
      field: Type.Literal("special_day"),
      /** `2026-12-31`, today or later on the shop's clock. */
      date: Type.String(),
      /** Null: the date has the hours of its weekday on that side. */
      pantry: Type.Union([specialDaySchema, Type.Null()]),
      google: Type.Union([specialDaySchema, Type.Null()]),
    },
    strict,
  ),
]);
export type GoogleProfileDifference = Static<typeof differenceSchema>;

const stateSchema = Type.Union([
  /** This deployment has no Google sign-in yet: Google has not approved Kiji. */
  Type.Literal("not_configured"),
  Type.Literal("not_connected"),
  /** A person signed in, and Google refuses the API for Kiji's project. */
  Type.Literal("waiting_for_google"),
  /** Google refuses the saved sign-in. */
  Type.Literal("reconnect"),
  /** The account manages more than one location. */
  Type.Literal("choose_location"),
  Type.Literal("connected"),
]);
export type GoogleProfileState = Static<typeof stateSchema>;

const locationSchema = Type.Object(
  {
    /** `locations/123`. */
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
    /** Null: the profile has no regular hours. */
    hours: Type.Union([weekHoursSchema, Type.Null()]),
    orderLinks: Type.Array(Type.String()),
    specialDays: Type.Array(specialDaySchema),
  },
  strict,
);
export type GoogleProfileSnapshot = Static<typeof profileSchema>;

/** What Pantry keeps of the last read: the profile, or the choice of one. */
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
    /** The person may sign in, choose the location and disconnect. */
    canManage: Type.Boolean(),
    /** What Pantry has today, also the values to copy by hand. */
    pantry: Type.Object(
      {
        name: Type.String(),
        /** Null: the shop has no saved opening hours (Plan 102). */
        hours: Type.Union([weekHoursSchema, Type.Null()]),
        timeZone: Type.Union([Type.String(), Type.Null()]),
        /** The special days of the shop from today on, in date order. */
        specialDays: Type.Array(specialDaySchema),
        orderPageUrl: Type.Union([Type.String(), Type.Null()]),
      },
      strict,
    ),
    /** The Business Profile account that the person signed in to. */
    account: Type.Union([Type.String(), Type.Null()]),
    /** The locations to choose from, in the state `choose_location`. */
    locations: Type.Array(locationSchema),
    profile: Type.Union([profileSchema, Type.Null()]),
    differences: Type.Array(differenceSchema),
    /** When Pantry last read the profile from Google. */
    readAt: Type.Union([NonNegativeInteger, Type.Null()]),
    /** Google did not answer the last read; the profile is the saved one. */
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
