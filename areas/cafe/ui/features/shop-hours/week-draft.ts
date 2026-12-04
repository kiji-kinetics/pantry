import {
  addShopDays,
  applyShopHoursChange,
  shopHoursOn,
  shopWeekday,
  type ShopHours,
  type ShopSpecialDay,
} from "@kiji-kinetics/control-api";

/**
 * The changes of the Shop hours page before a save. A change of one date is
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

export function sameHours(left: ShopHours, right: ShopHours): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export { shopHoursOn };
