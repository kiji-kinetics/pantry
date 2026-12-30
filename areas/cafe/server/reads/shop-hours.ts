import {
  addShopDays,
  isShopDate,
  shopHoursOn,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_DAY,
  orNull,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { dayInput } from "@kiji-kinetics/operations/read-window";
import { Type } from "typebox";
import { hoursText, WEEKDAYS } from "../clock-text";
import { readShopHoursAt, readShopHoursFrom } from "../data/shop-hours";

const DAYS = 62;

/** When the shop is open, as the Hours & roster page shows it (Plan 102). */
export const shopHoursRead = defineRead({
  id: "shop_hours.read",
  title: { en: "Shop hours", ja: "営業時間" },
  description:
    "Read when the shop is open, as the Hours & roster page shows it: the time zone, if the shop is open now and its next opening, the hours of each weekday, and the hours of each date from `from` (null for today) for `days` days (1 to 62). " +
    "A date with special true has its own hours, such as a holiday, with its reason. set false means that nobody saved the hours yet.",
  words: {
    en: "are we open, are we closed on a day, closed on New Year's Day, opening hours, closing time, when do we close today, holiday hours, day off, open on Sunday, special hours, time zone of the shop",
    ja: "営業時間、今日は何時まで開いていますか、開店時間、閉店時間、定休日、祝日の営業、休業日、日曜日は開いていますか、特別営業、臨時休業",
  },
  role: "viewer",
  readers: "page_roles",
  outsideApps: "may_read",
  input: Type.Object(
    {
      from: orNull(dayInput("The first date as YYYY-MM-DD, or null for today")),
      days: Type.Integer({ minimum: 1, maximum: DAYS }),
    },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "shop_hours", id: null }),
  view: Type.Object({
    /** False until a person saves the hours on the Hours & roster page. */
    set: Type.Boolean(),
    timeZone: orNull(writtenText("pantry", 64)),
    openNow: orNull(Type.Boolean()),
    /** In the shop's time zone, when the shop is closed now. */
    nextOpening: orNull(
      Type.Object({ date: ISO_DAY, time: writtenText("pantry", 5) }),
    ),
    week: Type.Array(
      Type.Object({
        weekday: writtenText("pantry", 9),
        hours: writtenText("pantry", 20),
      }),
      { maxItems: 7 },
    ),
    ...boundedList(
      "days",
      Type.Object({
        date: ISO_DAY,
        weekday: writtenText("pantry", 9),
        hours: writtenText("pantry", 20),
        special: Type.Boolean(),
        reason: writtenText("member", 80),
      }),
      DAYS,
    ),
  }),
  run: async ({ scope, now }: ReadContext<Env>, input) => {
    if (input.from !== null && !isShopDate(input.from))
      return {
        kind: "invalid",
        detail: "from must be a real date, such as 2026-12-24, or null",
      };
    const { database, organisationId } = scope;
    const current = await readShopHoursAt(database, organisationId, now);
    if (current === null)
      return {
        kind: "found",
        view: {
          set: false,
          timeZone: null,
          openNow: null,
          nextOpening: null,
          week: [],
          days: [],
          more: false,
        },
      };
    const today = shopLocalTime(current.timeZone, now).date;
    const from = input.from ?? today;
    // The hours of now hold no special day before today.
    const hours =
      from >= today
        ? current
        : ((await readShopHoursFrom(database, organisationId, from)) ??
          current);
    const { open, nextOpening } = shopOpenState(current, now);
    return {
      kind: "found",
      view: {
        set: true,
        timeZone: hours.timeZone,
        openNow: open,
        nextOpening:
          nextOpening === null
            ? null
            : {
                date: nextOpening.date,
                time: shopMinuteText(nextOpening.minute),
              },
        week: hours.week.map((day, index) => ({
          weekday: WEEKDAYS[index] ?? "",
          hours: hoursText(day),
        })),
        days: Array.from({ length: input.days }, (_, index) => {
          const day = shopHoursOn(hours, addShopDays(from, index));
          return {
            date: day.date,
            weekday: WEEKDAYS[day.weekday] ?? "",
            hours: hoursText(day),
            special: day.special,
            reason: day.reason,
          };
        }),
        more: false,
      },
    };
  },
});
