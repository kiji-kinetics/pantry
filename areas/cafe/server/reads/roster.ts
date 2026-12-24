import {
  isShopDate,
  rosterMinutes,
  rosterWeekDates,
  shopHoursOn,
  shopMinuteText,
  shopWeekday,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_DAY,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { dayInput } from "@kiji-kinetics/operations/read-window";
import { Type } from "typebox";
import { hoursText, WEEKDAYS } from "../clock-text";
import { readStaffRosterWeek } from "../data/staff-roster";

const PEOPLE = 200;
const SHIFTS_OF_DAY = 200;

/** `HH:MM` on the shop's clock. */
const SPAN = {
  starts: writtenText("pantry", 5),
  ends: writtenText("pantry", 5),
};

/** Who works in one week, as the Hours & roster page shows it (Plan 102). */
export const rosterRead = defineRead({
  id: "roster.read",
  title: { en: "Staff roster", ja: "シフト表" },
  description:
    "Read the staff roster of one week, as the Hours & roster page shows it: the people (personId, name, role, and their hours in the week), and for each date the shop hours, each shift and each gap. " +
    "A gap is a time when the shop is open and nobody works. week is a date of the week (YYYY-MM-DD), or null for this week. Times are HH:MM in the shop's time zone. " +
    "hoursSet false means that nobody saved the shop hours yet, so no date has a gap.",
  words: {
    en: "who works today, who is on shift, staff schedule, rota, shifts this week, who opens tomorrow, hours of an employee, gap in the roster, who covers Saturday, is anyone off, a time when nobody is in the shop, who is alone",
    ja: "シフト、今日は誰が働きますか、勤務表、出勤、今週のシフト、明日の早番、スタッフの勤務時間、シフトの空き、土曜日は誰がいますか、休みの人、誰もいない時間",
  },
  role: "operator",
  readers: "page_roles",
  outsideApps: "may_read",
  input: Type.Object(
    {
      week: orNull(
        dayInput("A date of the week as YYYY-MM-DD, or null for this week"),
      ),
    },
    { additionalProperties: false },
  ),
  subject: () => ({ type: "staff_roster", id: null }),
  view: Type.Object({
    /** False until a person saves the shop hours: then no date has a gap. */
    hoursSet: Type.Boolean(),
    timeZone: orNull(writtenText("pantry", 64)),
    weekStart: ISO_DAY,
    ...boundedList(
      "people",
      Type.Object({
        personId: RECORD_ID,
        name: writtenText("member", 60),
        role: writtenText("member", 60),
        archived: Type.Boolean(),
        /** The hours of the person's shifts in the week. */
        hours: Type.Number(),
      }),
      PEOPLE,
    ),
    days: Type.Array(
      Type.Object({
        date: ISO_DAY,
        weekday: writtenText("pantry", 9),
        shopHours: writtenText("pantry", 20),
        ...boundedList(
          "shifts",
          Type.Object({
            personId: RECORD_ID,
            name: writtenText("member", 60),
            ...SPAN,
          }),
          SHIFTS_OF_DAY,
        ),
        /** The times when the shop is open and nobody works. */
        gaps: Type.Array(Type.Object(SPAN), { maxItems: SHIFTS_OF_DAY }),
      }),
      { maxItems: 7 },
    ),
    totalHours: Type.Number(),
  }),
  run: async ({ scope, now }: ReadContext<Env>, { week }) => {
    if (week !== null && !isShopDate(week))
      return {
        kind: "invalid",
        detail: "week must be a real date, such as 2026-12-21, or null",
      };
    const { view, hours } = await readStaffRosterWeek(
      scope.database,
      scope.organisationId,
      week,
      now,
    );
    const names = new Map(
      view.people.map(({ personId, name }) => [personId, name]),
    );
    const shiftsOf = (personId: string) =>
      view.shifts.filter((shift) => shift.personId === personId);
    return {
      kind: "found",
      view: {
        hoursSet: hours !== null,
        timeZone: hours?.timeZone ?? null,
        weekStart: view.weekStart,
        // An archived person shows only with a shift in the week, as on the page.
        people: view.people
          .filter(
            ({ archived, personId }) =>
              !archived || shiftsOf(personId).length > 0,
          )
          .map(({ personId, name, role, archived }) => ({
            personId,
            name,
            role,
            archived,
            hours: rosterMinutes(shiftsOf(personId)) / 60,
          })),
        days: rosterWeekDates(view.weekStart).map((date) => ({
          date,
          weekday: WEEKDAYS[shopWeekday(date)] ?? "",
          shopHours:
            hours === null ? "not set" : hoursText(shopHoursOn(hours, date)),
          shifts: view.shifts
            .filter((shift) => shift.date === date)
            .map((shift) => ({
              personId: shift.personId,
              name: names.get(shift.personId) ?? "",
              ...clockSpan(shift),
            })),
          gaps: view.gaps.filter((gap) => gap.date === date).map(clockSpan),
          more: false,
        })),
        more: false,
        totalHours: rosterMinutes(view.shifts) / 60,
      },
    };
  },
});

function clockSpan(
  span: Readonly<{ startsAtMinute: number; endsAtMinute: number }>,
) {
  return {
    starts: shopMinuteText(span.startsAtMinute),
    ends: shopMinuteText(span.endsAtMinute),
  };
}
