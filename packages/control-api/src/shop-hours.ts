import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { strict } from "./device-shapes.ts";

/**
 * The opening hours of the shop (Plan 102). One Organisation is one shop. The
 * hours are a week of seven days, and special days that change one date, such
 * as a holiday. The Portal, the device alerts, the QR order page and the agent
 * read the hours of a date through `shopHoursOn`.
 *
 * A time is a minute of the day in the time zone of the shop. A date is the
 * calendar date there, as `YYYY-MM-DD`. Index 0 of the week is Monday.
 */

const DATE_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";

const dayHours = {
  closed: Type.Boolean(),
  opensAtMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
  closesAtMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
} as const;

const shopWeekdayHoursSchema = Type.Object(dayHours, strict);
export type ShopWeekdayHours = Static<typeof shopWeekdayHoursSchema>;

const shopDateSchema = Type.String({ pattern: DATE_PATTERN });

const shopSpecialDaySchema = Type.Object(
  {
    date: shopDateSchema,
    ...dayHours,
    /** Why the hours differ, for example "New Year". It can be empty. */
    reason: textLimit(Type.String({ maxLength: 80 })),
  },
  strict,
);
export type ShopSpecialDay = Static<typeof shopSpecialDaySchema>;

/** A person plans about a year ahead. */
export const SHOP_SPECIAL_DAY_LIMIT = 400;

const shopHoursSchema = Type.Object(
  {
    timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
    week: Type.Array(shopWeekdayHoursSchema, { minItems: 7, maxItems: 7 }),
    /** In the order of the dates, and one for a date. */
    specialDays: Type.Array(shopSpecialDaySchema, {
      maxItems: SHOP_SPECIAL_DAY_LIMIT,
    }),
  },
  strict,
);
export type ShopHours = Static<typeof shopHoursSchema>;

const shopHoursViewSchema = Type.Object(
  {
    ok: Type.Literal(true),
    /** Null until a person saves the hours. */
    hours: Type.Union([shopHoursSchema, Type.Null()]),
    /** A save replaces the special days from this date on. */
    specialDaysFrom: shopDateSchema,
  },
  strict,
);
export type ShopHoursView = Static<typeof shopHoursViewSchema>;

const shopHoursSaveSchema = Type.Object(
  { hours: shopHoursSchema, specialDaysFrom: shopDateSchema },
  strict,
);
export type ShopHoursSave = Static<typeof shopHoursSaveSchema>;

/** The hours of one date: its special day, or else its weekday. */
export type ShopDay = Readonly<{
  date: string;
  /** 0 is Monday. */
  weekday: number;
  closed: boolean;
  opensAtMinute: number;
  closesAtMinute: number;
  special: boolean;
  reason: string;
}>;

/** What a customer must know at one moment. */
export type ShopOpenState = Readonly<{
  open: boolean;
  today: ShopDay;
  /** The next opening after now. Null when the shop is open, or closed for 60 days. */
  nextOpening: Readonly<{ date: string; minute: number }> | null;
}>;

const DAY_MS = 86_400_000;

function dateInstant(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** True for a date of the calendar: `2027-02-30` is not one. */
export function isShopDate(date: string): boolean {
  if (!Value.Check(shopDateSchema, date)) return false;
  const instant = dateInstant(date);
  return (
    !Number.isNaN(instant) && new Date(instant).toISOString().startsWith(date)
  );
}

export function addShopDays(date: string, days: number): string {
  return new Date(dateInstant(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The weekday of a date; 0 is Monday. */
export function shopWeekday(date: string): number {
  return (new Date(dateInstant(date)).getUTCDay() + 6) % 7;
}

/** The Monday of the week of a date. */
export function shopWeekStart(date: string): string {
  return addShopDays(date, -shopWeekday(date));
}

export function isShopTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The date and the minute of the day in the shop, at an instant. */
export function shopLocalTime(
  timeZone: string,
  now: number,
): Readonly<{ date: string; minute: number }> {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((entry) => entry.type === type)?.value ?? "0";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    minute: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

function holdsDayRule(day: ShopWeekdayHours): boolean {
  return day.opensAtMinute < day.closesAtMinute;
}

/**
 * Null unless the value is a week of seven days with an opening before each
 * closing, a time zone that exists, and special days on real dates, one for a
 * date, in the order of the dates.
 */
export function parseShopHours(raw: unknown): ShopHours | null {
  if (!Value.Check(shopHoursSchema, raw)) return null;
  if (!isShopTimeZone(raw.timeZone)) return null;
  if (!raw.week.every(holdsDayRule)) return null;
  let before = "";
  for (const day of raw.specialDays) {
    if (!isShopDate(day.date) || !holdsDayRule(day) || day.date <= before)
      return null;
    before = day.date;
  }
  return raw;
}

export function parseShopHoursView(raw: unknown): ShopHoursView | null {
  if (!Value.Check(shopHoursViewSchema, raw)) return null;
  return raw.hours === null || parseShopHours(raw.hours) !== null ? raw : null;
}

export function parseShopHoursSave(raw: unknown): ShopHoursSave | null {
  if (!Value.Check(shopHoursSaveSchema, raw)) return null;
  if (!isShopDate(raw.specialDaysFrom) || parseShopHours(raw.hours) === null)
    return null;
  return raw.hours.specialDays.every((day) => day.date >= raw.specialDaysFrom)
    ? raw
    : null;
}

export function shopHoursOn(hours: ShopHours, date: string): ShopDay {
  const weekday = shopWeekday(date);
  const special = hours.specialDays.find((day) => day.date === date);
  const day = special ?? hours.week[weekday];
  if (day === undefined) throw new Error("A shop week has seven days.");
  return {
    date,
    weekday,
    closed: day.closed,
    opensAtMinute: day.opensAtMinute,
    closesAtMinute: day.closesAtMinute,
    special: special !== undefined,
    reason: special?.reason ?? "",
  };
}

/** How far `shopOpenState` looks for the next opening. */
const NEXT_OPENING_DAYS = 60;

export function shopOpenState(hours: ShopHours, now: number): ShopOpenState {
  const local = shopLocalTime(hours.timeZone, now);
  const today = shopHoursOn(hours, local.date);
  const open =
    !today.closed &&
    local.minute >= today.opensAtMinute &&
    local.minute < today.closesAtMinute;
  if (open) return { open, today, nextOpening: null };
  if (!today.closed && local.minute < today.opensAtMinute)
    return {
      open,
      today,
      nextOpening: { date: today.date, minute: today.opensAtMinute },
    };
  for (let ahead = 1; ahead <= NEXT_OPENING_DAYS; ahead += 1) {
    const day = shopHoursOn(hours, addShopDays(local.date, ahead));
    if (!day.closed)
      return {
        open,
        today,
        nextOpening: { date: day.date, minute: day.opensAtMinute },
      };
  }
  return { open, today, nextOpening: null };
}

/** `HH:MM` of a minute of the day; the end of the day is `24:00`. */
export function shopMinuteText(minute: number): string {
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
