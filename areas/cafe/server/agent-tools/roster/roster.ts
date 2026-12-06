import { Type } from "typebox";
import {
  isShopDate,
  STAFF_PERSON_ID_PATTERN,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import type { StaffShiftSet } from "../../data/staff-roster";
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

export const rosterShiftSet = defineRosterTool({
  name: "roster_shift_set",
  description:
    "Add, change or remove the shift of one person on one date, as a person does on the Hours & roster page. A person has at most one shift on a date, so a new shift replaces the shift of that date. " +
    "Give personId from roster_read, the date, and starts and ends as HH:MM in the shop's time zone (24:00 is midnight; a shift ends on its own date). Send starts and ends null to remove the shift. " +
    "Read roster_read first. Only when the person asks. It does not add, rename or archive a person: a person does that on the page.",
  input: Type.Object(
    {
      personId: Type.String({ pattern: STAFF_PERSON_ID_PATTERN }),
      date: Type.String({ pattern: DATE_PATTERN }),
      starts: Type.Union([Type.String({ pattern: TIME_PATTERN }), Type.Null()]),
      ends: Type.Union([Type.String({ pattern: TIME_PATTERN }), Type.Null()]),
    },
    { additionalProperties: false },
  ),
  decode: (input): StaffShiftSet => {
    const startsAtMinute = minuteOf(input.starts);
    const endsAtMinute = minuteOf(input.ends);
    if (!isShopDate(input.date))
      throw new ProposalArgumentError(
        "roster_shift_set needs date as a real date, such as 2026-12-25.",
      );
    if (startsAtMinute === null && endsAtMinute === null)
      return { personId: input.personId, date: input.date, shift: null };
    if (
      startsAtMinute === null ||
      endsAtMinute === null ||
      startsAtMinute >= endsAtMinute ||
      startsAtMinute > 1439
    )
      throw new ProposalArgumentError(
        "roster_shift_set needs starts before ends on the same date, such as 09:00 and 17:00, or both null to remove the shift.",
      );
    return {
      personId: input.personId,
      date: input.date,
      shift: { startsAtMinute, endsAtMinute },
    };
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason: "The same shift again changes nothing.",
  },
  selection: { kind: "capability", capability: CAPABILITY_KEYS.rosterSave },
  unavailable: "roster shift change is unavailable",
  prepare: ({ setRosterShift }) =>
    setRosterShift === undefined
      ? undefined
      : (request, call) => setRosterShift(request, call.operationId),
});
