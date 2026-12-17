import {
  rosterMinutes,
  rosterWeekDates,
  shopHoursOn,
  shopMinuteText,
  shopWeekday,
  type ShopHours,
  type StaffRosterView,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  readMemberRecord,
  requireLiveMember,
} from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import type { ToolEffect } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  readStaffRosterWeek,
  setStaffShifts,
  type StaffRosterSaveError,
  type StaffShiftsSet,
} from "../../data/staff-roster";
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
    setRosterShift: tool(setRosterShiftForEmbeddedHarness),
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

/**
 * The shifts of one person on one date, as the page sets them. The person who asked
 * must be an operator, an admin or the owner now. The change is a record of
 * the roster only, so it runs at once with a receipt; no card waits.
 */
async function setRosterShiftForEmbeddedHarness(
  context: SessionToolContext,
  request: StaffShiftsSet,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { execution, lease } = context;
  const member = await requireLiveMember(
    context,
    (each) => roleMayOperate(each.role),
    () =>
      new RosterRequestError(
        `Only an operator, an admin or the owner changes a shift, ${NOT_STAFF} Nothing changed.`,
      ),
  );
  const { scope } = execution;
  const spans = request.shifts.map(clockSpan);
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "roster shift information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.rosterSave,
      integrationAccountId: "platform",
      resourceScope: "roster:cafe",
      approvalSatisfied: false,
    },
    action: {
      operation: "roster.shift_set",
      arguments: {
        personId: request.personId,
        date: request.date,
        ...(spans.length === 0 ? { removed: true } : { shifts: spans }),
      },
    },
    refusal: (decision) => `Roster shift change is not authorized: ${decision}`,
    run: async () => {
      const saved = await setStaffShifts(scope.database, {
        organisationId: scope.organisationId,
        set: request,
        userId: member.userId,
        now: Date.now(),
      });
      if (!saved.ok) throw new RosterRequestError(refusalText(saved.error));
      const digest = await digestCanonical({
        sessionId: lease.session.sessionId,
        turnId: lease.turn.turnId,
        operationId,
        personId: request.personId,
        date: request.date,
      });
      const times = spans
        .map((span) => `from ${span.starts} to ${span.ends}`)
        .join(" and ");
      return {
        receiptId: `roster_${digest.replace(/[^0-9a-f]/gu, "").slice(-40)}`,
        result:
          spans.length === 0
            ? `The person has no shift on ${request.date} now. Call roster_read to see the gaps of the week.`
            : `The person works on ${request.date} ${times} now. Call roster_read to see the gaps of the week.`,
      };
    },
  };
}

function refusalText(error: StaffRosterSaveError): string {
  switch (error) {
    case "staff_person_unknown":
      return "The roster has no person with that personId. Nothing changed. Call roster_read for the people.";
    case "staff_person_archived":
      return "That person is archived, so the person gets no new shift. Nothing changed. Tell the person who asked.";
    case "staff_roster_changed":
      return "Another person changed this shift at the same time. Nothing changed. Call roster_read before you try again.";
    case "staff_roster_invalid":
    case "staff_person_limit":
      return "The roster refused these shifts. A shift starts before it ends on one date, and two shifts of a date do not overlap. Nothing changed.";
    default:
      return assertNever(error);
  }
}
