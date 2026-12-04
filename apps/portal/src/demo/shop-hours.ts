import {
  addShopDays,
  shopLocalTime,
  shopWeekStart,
  type ShopHours,
} from "@kiji-kinetics/control-api";

import { localText } from "./language";
import { isRead, ok, refused, type DemoArea } from "./answers";

/*
 * The Shop hours page of the demo (Plan 102): a café open from 08:00, closed
 * on Tuesday, with a late Christmas Eve and the New Year holiday. A save is
 * refused, as each change of the demo is.
 */

const TIME_ZONE = "Asia/Tokyo";

function demoHours(now: number): Readonly<{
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

export const shopHoursArea: DemoArea = (request) => {
  if (request.path !== "/shop-hours") return null;
  if (!isRead(request))
    return refused(
      "demo_not_saved",
      localText(
        "This is example data. The hours were not saved.",
        "これは見本のデータです。営業時間は保存されていません。",
      ),
    );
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
