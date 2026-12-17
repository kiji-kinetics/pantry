import {
  addShopDays,
  applyShopHoursChange,
  shopHoursOn,
  shopWeekday,
  type ShopHours,
  type ShopSpecialDay,
} from "@kiji-kinetics/control-api";

/**
 * The changes of the shop hours on the Hours & roster page before a save. A change of one date is
 * a special day; a change of each weekday changes the week and removes the
 * special day of that date.
 */

export type ChangeScope = "date" | "weekday";

export type DayChange = Readonly<{
  closed: boolean;
  opensAtMinute: number;
  closesAtMinute: number;
  reason: string;
}>;

/** The hours of a shop that has saved none: 10:00 to 19:00 each day. */
export function firstHours(timeZone: string): ShopHours {
  return {
    timeZone,
    week: Array.from({ length: 7 }, () => ({
      closed: false,
      opensAtMinute: 10 * 60,
      closesAtMinute: 19 * 60,
    })),
    specialDays: [],
  };
}

export function changeDay(
  hours: ShopHours,
  date: string,
  scope: ChangeScope,
  change: DayChange,
): ShopHours {
  const day = {
    closed: change.closed,
    opensAtMinute: change.opensAtMinute,
    closesAtMinute: change.closesAtMinute,
  };
  if (scope === "date")
    return applyShopHoursChange(hours, {
      kind: "date",
      date,
      day,
      reason: change.reason,
    });
  // A change of each weekday from a date ends the special day of that date.
  return applyShopHoursChange(
    applyShopHoursChange(hours, { kind: "date_cleared", date }),
    { kind: "weekday", weekday: shopWeekday(date), day },
  );
}

/** Monday to Friday, and Saturday and Sunday, as numbers of a weekday. */
export const WORK_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4];
export const WEEKEND_WEEKDAYS: readonly number[] = [5, 6];
export const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

/** Gives the hours of a date to each of the weekdays. */
export function copyDayToWeekdays(
  hours: ShopHours,
  date: string,
  weekdays: readonly number[],
): ShopHours {
  const { closed, opensAtMinute, closesAtMinute } = shopHoursOn(hours, date);
  return weekdays.reduce(
    (next, weekday) =>
      applyShopHoursChange(next, {
        kind: "weekday",
        weekday,
        day: { closed, opensAtMinute, closesAtMinute },
      }),
    hours,
  );
}

/** A period of special days has a maximum of 31 days. */
export const SPECIAL_PERIOD_DAYS = 31;

/** The count of days from a date to a date, both counted. */
export function periodDays(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    ) + 1
  );
}

/**
 * Makes each date of a period a special day with the same hours and reason,
 * such as a New Year break or a late Christmas Eve.
 */
export function setPeriod(
  hours: ShopHours,
  from: string,
  to: string,
  change: DayChange,
): ShopHours {
  let next = hours;
  for (let date = from; date <= to; date = addShopDays(date, 1))
    next = changeDay(next, date, "date", change);
  return next;
}

/** Removes the special day of each date of a period: the weekday hours apply again. */
export function clearPeriod(
  hours: ShopHours,
  from: string,
  to: string,
): ShopHours {
  let next = hours;
  for (let date = from; date <= to; date = addShopDays(date, 1))
    next = applyShopHoursChange(next, { kind: "date_cleared", date });
  return next;
}

/**
 * Moves the change of a weekday to its date only: the weekday gets back the
 * hours that it had (`base`), and the date becomes a special day with the
 * hours that the page shows.
 */
export function moveChangeToDate(
  hours: ShopHours,
  date: string,
  base: ShopHours["week"][number],
): ShopHours {
  const day = shopHoursOn(hours, date);
  return changeDay(
    applyShopHoursChange(hours, {
      kind: "weekday",
      weekday: shopWeekday(date),
      day: base,
    }),
    date,
    "date",
    { ...day, reason: day.reason },
  );
}

export function weekDates(weekStart: string): readonly string[] {
  return Array.from({ length: 7 }, (_, index) => addShopDays(weekStart, index));
}

/** The special days from a date on, for the list under the week. */
export function specialDaysFrom(
  hours: ShopHours,
  date: string,
): readonly ShopSpecialDay[] {
  return hours.specialDays.filter((day) => day.date >= date);
}

/** Days in a row with the same hours and reason, such as a New Year break. */
export type SpecialDayRun = Readonly<{
  from: string;
  to: string;
  day: ShopSpecialDay;
}>;

export function specialDayRuns(
  days: readonly ShopSpecialDay[],
): readonly SpecialDayRun[] {
  const runs: SpecialDayRun[] = [];
  for (const day of days) {
    const last = runs.at(-1);
    if (
      last !== undefined &&
      addShopDays(last.to, 1) === day.date &&
      last.day.closed === day.closed &&
      last.day.reason === day.reason &&
      (day.closed ||
        (last.day.opensAtMinute === day.opensAtMinute &&
          last.day.closesAtMinute === day.closesAtMinute))
    )
      runs[runs.length - 1] = { ...last, to: day.date };
    else runs.push({ from: day.date, to: day.date, day });
  }
  return runs;
}

/**
 * The span of the time lines of a week, in whole hours: one hour before the
 * earliest opening or shift of the week to one hour after the latest closing
 * or shift. A week that is closed on each day and has no shift shows 07:00 to
 * 22:00.
 */
export function weekAxis(
  hours: ShopHours,
  dates: readonly string[],
  shifts: readonly Readonly<{
    startsAtMinute: number;
    endsAtMinute: number;
  }>[],
): Readonly<{ from: number; to: number }> {
  const open = dates
    .map((date) => shopHoursOn(hours, date))
    .filter((day) => !day.closed);
  const starts = [
    ...open.map((day) => day.opensAtMinute),
    ...shifts.map((shift) => shift.startsAtMinute),
  ];
  const ends = [
    ...open.map((day) => day.closesAtMinute),
    ...shifts.map((shift) => shift.endsAtMinute),
  ];
  if (starts.length === 0) return { from: 7 * 60, to: 22 * 60 };
  const opens = Math.min(...starts);
  const closes = Math.max(...ends);
  return {
    from: Math.max(0, Math.floor(opens / 60) * 60 - 60),
    to: Math.min(24 * 60, Math.ceil(closes / 60) * 60 + 60),
  };
}

export function sameHours(left: ShopHours, right: ShopHours): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export { shopHoursOn };
