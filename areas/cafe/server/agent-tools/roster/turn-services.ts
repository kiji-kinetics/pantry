import {
  rosterMinutes,
  rosterWeekDates,
  shopHoursOn,
  shopMinuteText,
  shopWeekday,
  type ShopHours,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  readMemberRecord,
} from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import { readStaffRosterWeek } from "../../data/staff-roster";
import { hoursText, WEEKDAYS } from "../hours/clock-text";
import {
  RosterRequestError,
  type RosterReadRequest,
  type RosterToolRead,
  type RosterToolServices,
} from "./services";

/** What a turn gets for the roster tools (Plan 102 phase 2). */
export function rosterToolServices(turn: ToolTurnContext): RosterToolServices {
  const tool = withToolContext(turn);
  return {
    readRoster: tool(readRosterForEmbeddedHarness),
  };
}

const NOT_STAFF =
  "and the person who asked does not have that role now. Tell the person. Do not ask for a permission or retry.";

/**
 * The roster of one week for the agent: what the Hours & roster page shows.
 * An operator, an admin and the owner may read it, under the source label of
 * the roster (D5).
 */
function readRosterForEmbeddedHarness(
  context: SessionToolContext,
  request: RosterReadRequest,
): Promise<RosterToolRead> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "staff_roster",
    recordId: "staff-roster",
    mayRead: (member) => roleMayOperate(member.role),
    refusal: () =>
      new RosterRequestError(
        `Only an operator, an admin or the owner reads the staff roster, ${NOT_STAFF} Nothing was read.`,
      ),
    read: async () => {
      const week = await readStaffRosterWeek(
        scope.database,
        scope.organisationId,
        request.week,
        Date.now(),
      );
      return rosterToolRead(week.view, week.hours);
    },
  });
}

function clockSpan(
  span: Readonly<{ startsAtMinute: number; endsAtMinute: number }>,
): Readonly<{ starts: string; ends: string }> {
  return {
    starts: shopMinuteText(span.startsAtMinute),
    ends: shopMinuteText(span.endsAtMinute),
  };
}

function rosterToolRead(
  view: StaffRosterView,
  hours: ShopHours | null,
): RosterToolRead {
  const names = new Map(
    view.people.map((person) => [person.personId, person.name]),
  );
  return {
    hoursSet: hours !== null,
    timeZone: hours?.timeZone ?? null,
    weekStart: view.weekStart,
    // An archived person shows only with a shift in the week, as on the page.
    people: view.people
      .filter(
        (person) =>
          !person.archived ||
          view.shifts.some((shift) => shift.personId === person.personId),
      )
      .map((person) => ({
        personId: person.personId,
        name: person.name,
        role: person.role,
        archived: person.archived,
        hours:
          rosterMinutes(
            view.shifts.filter((shift) => shift.personId === person.personId),
          ) / 60,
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
    })),
    totalHours: rosterMinutes(view.shifts) / 60,
  };
}
