import {
  addShopDays,
  isShopDate,
  rosterWeekDates,
  rosterWeekGaps,
  shopHoursOn,
  shopLocalTime,
  shopWeekStart,
  shopWeekday,
  type ShopHours,
  type StaffPerson,
  type StaffShift,
} from "@kiji-kinetics/control-api";

import { localText } from "./language";
import { isRead, ok, refused, type DemoArea } from "./answers";

/*
 * The Hours & roster page of the demo (Plan 102): a café open from 08:00, closed
 * on Tuesday, with a late Christmas Eve and the New Year holiday, and four
 * people on its roster. The bakers start before the opening, and two people
 * share the counter. On Friday nobody works for one hour in the afternoon:
 * the one gap of a week. On Saturday the owner works a split shift: the early
 * bake, and the close of the shop. A save is refused, as each change of the
 * demo is.
 */

const TIME_ZONE = "Asia/Tokyo";

/** The demo shop's hours; the Google Maps section of Menu Designer reads them too. */
export function demoHours(now: number): Readonly<{
  hours: ShopHours;
  specialDaysFrom: string;
}> {
  const today = shopLocalTime(TIME_ZONE, now).date;
  const year = Number(today.slice(0, 4));
  const day = (opens: number, closes: number) => ({
    closed: false,
    opensAtMinute: opens * 60,
    closesAtMinute: closes * 60,
  });
  const closed = {
    closed: true,
    opensAtMinute: 8 * 60,
    closesAtMinute: 18 * 60,
  };
  // The holidays of the year of today; after New Year, those of the next year.
  const holidayYear = today > `${year}-01-03` ? year : year - 1;
  return {
    hours: {
      timeZone: TIME_ZONE,
      week: [
        day(8, 18),
        closed,
        day(8, 18),
        day(8, 18),
        day(8, 19),
        day(9, 19),
        day(9, 17),
      ],
      specialDays: [
        {
          date: `${holidayYear}-12-24`,
          ...day(8, 21),
          reason: localText("Christmas Eve", "クリスマスイブ"),
        },
        ...[31, 1, 2, 3].map((date, index) => ({
          date:
            index === 0
              ? `${holidayYear}-12-31`
              : `${holidayYear + 1}-01-0${date}`,
          ...closed,
          reason: localText("New Year", "年末年始"),
        })),
      ],
    },
    specialDaysFrom: addShopDays(shopWeekStart(today), -7),
  };
}

const staff = (index: number): string =>
  `staff_00000000-0000-4000-8000-00000000000${String(index)}`;

const AIKO = staff(1);
const REN = staff(2);
const MEI = staff(3);
const SOTA = staff(4);

function demoPeople(): readonly StaffPerson[] {
  const person = (
    personId: string,
    name: string,
    role: string,
  ): StaffPerson => ({ personId, name, role, archived: false });
  return [
    person(
      AIKO,
      localText("Aiko", "愛子"),
      localText("Owner, baker", "オーナー・製造"),
    ),
    person(REN, localText("Ren", "蓮"), localText("Baker", "製造")),
    person(MEI, localText("Mei", "芽衣"), localText("Counter", "カウンター")),
    person(SOTA, localText("Sota", "蒼太"), localText("Counter", "カウンター")),
  ];
}

/** Friday: the counter has an hour with nobody, from 15:00 to 16:00. */
const GAP_WEEKDAY = 4;
/** Saturday: the owner bakes early and comes back to close the shop. */
const SPLIT_WEEKDAY = 5;

/** The shifts of each open date of a week, from the hours of the date. */
function demoShifts(hours: ShopHours, weekStart: string): StaffShift[] {
  return rosterWeekDates(weekStart).flatMap((date) => {
    const day = shopHoursOn(hours, date);
    if (day.closed) return [];
    const opens = day.opensAtMinute;
    const closes = day.closesAtMinute;
    const shift = (
      personId: string,
      startsAtMinute: number,
      endsAtMinute: number,
    ): StaffShift => ({ personId, date, startsAtMinute, endsAtMinute });
    const middle = opens + Math.floor((closes - opens) / 60) * 30;
    const gap = shopWeekday(date) === GAP_WEEKDAY;
    const early = Math.max(0, opens - 120);
    return [
      ...(shopWeekday(date) === SPLIT_WEEKDAY
        ? [shift(AIKO, early, opens + 120), shift(AIKO, closes - 240, closes)]
        : [shift(AIKO, early, opens + 300)]),
      shift(REN, Math.max(0, opens - 60), opens + 360),
      gap ? shift(MEI, opens, 15 * 60) : shift(MEI, opens, middle + 30),
      gap ? shift(SOTA, 16 * 60, closes) : shift(SOTA, middle - 30, closes),
    ];
  });
}

const NOT_SAVED_HOURS = refused(
  "demo_not_saved",
  localText(
    "This is example data. The hours and the roster were not saved.",
    "これは見本のデータです。営業時間とシフトは保存されていません。",
  ),
);

/** The roster of the week of `week`, or of this week. */
export const rosterArea: DemoArea = (request) => {
  if (request.path !== "/roster") return null;
  if (!isRead(request)) return NOT_SAVED_HOURS;
  const now = Date.now();
  const { hours } = demoHours(now);
  const week = request.query.get("week");
  const weekStart = shopWeekStart(
    week !== null && isShopDate(week)
      ? week
      : shopLocalTime(TIME_ZONE, now).date,
  );
  const shifts = demoShifts(hours, weekStart);
  return ok({
    weekStart,
    people: demoPeople(),
    shifts,
    previousWeek: demoShifts(hours, addShopDays(weekStart, -7)),
    gaps: rosterWeekGaps(hours, rosterWeekDates(weekStart), shifts),
  });
};

export const shopHoursArea: DemoArea = (request) => {
  if (request.path !== "/shop-hours") return null;
  if (!isRead(request)) return NOT_SAVED_HOURS;
  const { hours, specialDaysFrom } = demoHours(Date.now());
  return ok({
    hours: {
      ...hours,
      specialDays: hours.specialDays.filter(
        (day) => day.date >= specialDaysFrom,
      ),
    },
    specialDaysFrom,
  });
};
