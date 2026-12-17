import { Type } from "typebox";
import {
  holdsDayShifts,
  isShopDate,
  STAFF_PERSON_ID_PATTERN,
  STAFF_SHIFTS_PER_DAY,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import type { StaffShiftsSet } from "../../data/staff-roster";
import { DATE_PATTERN, minuteOf, TIME_PATTERN } from "../hours/clock-text";
import { defineRosterTool, type RosterReadRequest } from "./services";

/** The staff roster of the Hours & roster page for the Portal chat agent (Plan 102). */

export const rosterRead = defineRosterTool({
  name: "roster_read",
  description:
    "Read the staff roster of one week, as the Hours & roster page shows it: the people (personId, name, role, and their hours in the week), and for each date the shop hours, each shift and each gap. " +
    "A gap is a time when the shop is open and nobody works. week is a date of the week (YYYY-MM-DD), or null for this week. Times are HH:MM in the shop's time zone. " +
    "hoursSet false means that nobody saved the shop hours yet, so no date has a gap.",
  input: Type.Object(
    { week: Type.Union([Type.String({ pattern: DATE_PATTERN }), Type.Null()]) },
    { additionalProperties: false },
  ),
  decode: (input): RosterReadRequest => {
    if (input.week !== null && !isShopDate(input.week))
      throw new ProposalArgumentError(
        "roster_read needs week as a real date, such as 2026-12-21, or null for this week.",
      );
    return input;
  },
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.rosterRead },
  unavailable: "roster read is unavailable",
  handler: ({ readRoster }) =>
    readRoster === undefined ? undefined : (request) => readRoster(request),
});

const clockSpanSchema = Type.Object(
  {
    starts: Type.String({ pattern: TIME_PATTERN }),
    ends: Type.String({ pattern: TIME_PATTERN }),
  },
  { additionalProperties: false },
);

const SHIFTS_REFUSAL =
  "roster_shift_set needs each shift with starts before ends on the same date, such as 09:00 and 17:00, and two shifts that do not overlap, the earlier one first. Send an empty list to remove the shifts.";

export const rosterShiftSet = defineRosterTool({
  name: "roster_shift_set",
  description:
    "Set the shifts of one person on one date, as a person does on the Hours & roster page. The list replaces the shifts of that date: one shift, two shifts that do not overlap (a split shift, the earlier one first), or an empty list to remove them. " +
    "Give personId from roster_read, the date, and for each shift starts and ends as HH:MM in the shop's time zone (24:00 is midnight; a shift ends on its own date). To add a second shift, send the first shift again with it. " +
    "Read roster_read first. Only when the person asks. It does not add, rename, remove or restore a person: a person does that on the page.",
  input: Type.Object(
    {
      personId: Type.String({ pattern: STAFF_PERSON_ID_PATTERN }),
      date: Type.String({ pattern: DATE_PATTERN }),
      shifts: Type.Array(clockSpanSchema, { maxItems: STAFF_SHIFTS_PER_DAY }),
    },
    { additionalProperties: false },
  ),
  decode: (input): StaffShiftsSet => {
    if (!isShopDate(input.date))
      throw new ProposalArgumentError(
        "roster_shift_set needs date as a real date, such as 2026-12-25.",
      );
    const shifts = input.shifts.map((shift) => {
      const startsAtMinute = minuteOf(shift.starts);
      const endsAtMinute = minuteOf(shift.ends);
      if (
        startsAtMinute === null ||
        endsAtMinute === null ||
        startsAtMinute > 1439
      )
        throw new ProposalArgumentError(SHIFTS_REFUSAL);
      return { startsAtMinute, endsAtMinute };
    });
    if (!holdsDayShifts(shifts))
      throw new ProposalArgumentError(SHIFTS_REFUSAL);
    return { personId: input.personId, date: input.date, shifts };
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason: "The same shifts again change nothing.",
  },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.rosterSave },
  unavailable: "roster shift change is unavailable",
  prepare: ({ setRosterShift }) =>
    setRosterShift === undefined
      ? undefined
      : (request, call) => setRosterShift(request, call.operationId),
});
