import {
  localClock,
  localDate,
  localMidnight,
  shiftDate,
} from "@kiji-kinetics/contract-schema/time-zone";

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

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

export function startOfDay(at: number, timeZone: string | null = null): number {
  if (timeZone !== null)
    return localMidnight(localDate(at, timeZone), timeZone);
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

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
