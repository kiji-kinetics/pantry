import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

import { StrictObject } from "./schema.ts";
import { isKnownTimeZone } from "./time-zone.ts";
import { textLimit } from "./text-limit.ts";

const DATE_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";

const dayHours = {
  closed: Type.Boolean(),
  opensAtMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
  closesAtMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
} as const;

export const shopWeekdayHoursSchema = StrictObject(dayHours);
export type ShopWeekdayHours = Static<typeof shopWeekdayHoursSchema>;

export const shopDateSchema = Type.String({ pattern: DATE_PATTERN });

const shopSpecialDaySchema = StrictObject({
  date: shopDateSchema,
  ...dayHours,
  reason: textLimit(Type.String({ maxLength: 80 })),
});
export type ShopSpecialDay = Static<typeof shopSpecialDaySchema>;

const SHOP_SPECIAL_DAY_LIMIT = 400;

export const shopHoursSchema = StrictObject({
  timeZone: textLimit(Type.String({ minLength: 1, maxLength: 64 })),
  week: Type.Array(shopWeekdayHoursSchema, { minItems: 7, maxItems: 7 }),
  specialDays: Type.Array(shopSpecialDaySchema, {
    maxItems: SHOP_SPECIAL_DAY_LIMIT,
  }),
});
export type ShopHours = Static<typeof shopHoursSchema>;

export type ShopDay = Readonly<{
  date: string;
  weekday: number;
  closed: boolean;
  opensAtMinute: number;
  closesAtMinute: number;
  special: boolean;
  reason: string;
}>;

export type ShopMoment = Readonly<{ date: string; minute: number }>;

type ShopOpenState = Readonly<{
  open: boolean;
  today: ShopDay;
  nextOpening: ShopMoment | null;
}>;

const DAY_MS = 86_400_000;

function dateInstant(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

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

export function shopWeekday(date: string): number {
  return (new Date(dateInstant(date)).getUTCDay() + 6) % 7;
}

export function shopWeekStart(date: string): string {
  return addShopDays(date, -shopWeekday(date));
}

export { isKnownTimeZone };

export function shopLocalTime(timeZone: string, now: number): ShopMoment {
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

export function parseShopHours(raw: unknown): ShopHours | null {
  if (!Value.Check(shopHoursSchema, raw)) return null;
  if (!isKnownTimeZone(raw.timeZone)) return null;
  if (!raw.week.every(holdsDayRule)) return null;
  let before = "";
  for (const day of raw.specialDays) {
    if (!isShopDate(day.date) || !holdsDayRule(day) || day.date <= before)
      return null;
    before = day.date;
  }
  return raw;
}

export function shopHoursFrom(hours: ShopHours, now: number): ShopHours {
  const today = shopLocalTime(hours.timeZone, now).date;
  return {
    ...hours,
    specialDays: hours.specialDays.filter((day) => day.date >= today),
  };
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

const NEXT_OPENING_DAYS = 60;

export function isShopOpenAt(hours: ShopHours, instant: number): boolean {
  const local = shopLocalTime(hours.timeZone, instant);
  return dayIsOpenAt(shopHoursOn(hours, local.date), local.minute);
}

function dayIsOpenAt(day: ShopDay, minute: number): boolean {
  return (
    !day.closed && minute >= day.opensAtMinute && minute < day.closesAtMinute
  );
}

export function shopOpenState(hours: ShopHours, now: number): ShopOpenState {
  const local = shopLocalTime(hours.timeZone, now);
  const today = shopHoursOn(hours, local.date);
  const open = dayIsOpenAt(today, local.minute);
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

export function shopMinuteText(minute: number): string {
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
