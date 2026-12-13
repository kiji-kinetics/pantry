import {
  localClock,
  localDate,
  localMidnight,
  shiftDate,
} from "@kiji-kinetics/contract-schema/time-zone";

/*
 * The days of the Portal on one clock. A `timeZone` of null is the clock of
 * the browser; an IANA zone, such as the shop's `Asia/Tokyo`, is the clock of
 * that place, whatever the browser's zone is. The day close and the books
 * count a day on the shop's clock, so a card that shows "today" of a shop
 * reads it with that zone.
 */

/** The IANA time zone of the browser. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The calendar day (`YYYY-MM-DD`) of `at` on the clock. */
export function calendarDay(
  at: number,
  timeZone: string | null = null,
): string {
  if (timeZone !== null) return localDate(at, timeZone);
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${String(date.getFullYear())}-${month}-${day}`;
}

/** The start of the day of `at`. */
export function startOfDay(at: number, timeZone: string | null = null): number {
  if (timeZone !== null)
    return localMidnight(localDate(at, timeZone), timeZone);
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * The start of the day `days` calendar days after the day that starts at
 * `dayStart`. A day of daylight saving keeps it right.
 */
export function dayAfter(
  dayStart: number,
  days: number,
  timeZone: string | null = null,
): number {
  if (timeZone !== null)
    return localMidnight(
      shiftDate(localDate(dayStart, timeZone), days),
      timeZone,
    );
  const date = new Date(dayStart);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** The weekday (0 is Sunday) and the hour of `at` on the clock. */
export function weekdayAndHour(
  at: number,
  timeZone: string | null = null,
): Readonly<{ weekday: number; hour: number }> {
  if (timeZone === null) {
    const date = new Date(at);
    return { weekday: date.getDay(), hour: date.getHours() };
  }
  const clock = new Date(localClock(at, timeZone).asUtc);
  return { weekday: clock.getUTCDay(), hour: clock.getUTCHours() };
}
