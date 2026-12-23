import { Type } from "typebox";
import { isShopDate } from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import { DATE_PATTERN } from "../hours/clock-text";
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
