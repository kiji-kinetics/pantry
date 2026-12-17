import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { StaffShiftsSet } from "../../data/staff-roster";

/** One time span of a day, as `HH:MM` on the shop's clock. */
type ClockSpan = Readonly<{ starts: string; ends: string }>;

/** The roster of one week as the agent reads it (Plan 102 phase 2). */
export type RosterToolRead = Readonly<{
  /** False until a person saves the shop hours: then no date has a gap. */
  hoursSet: boolean;
  timeZone: string | null;
  weekStart: string;
  people: readonly Readonly<{
    personId: string;
    name: string;
    role: string;
    archived: boolean;
    /** The hours of the person's shifts in the week. */
    hours: number;
  }>[];
  days: readonly Readonly<{
    date: string;
    weekday: string;
    shopHours: string;
    shifts: readonly (ClockSpan &
      Readonly<{ personId: string; name: string }>)[];
    /** The times when the shop is open and nobody works. */
    gaps: readonly ClockSpan[];
  }>[];
  totalHours: number;
}>;

export type RosterReadRequest = Readonly<{
  /** A date of the week; null for this week. */
  week: string | null;
}>;

/** A roster request that was refused, in words that the agent can act on. */
export class RosterRequestError extends ToolRequestError {}

/** What a turn gives to the roster tools. */
export type RosterToolServices = {
  readonly readRoster: (request: RosterReadRequest) => Promise<RosterToolRead>;
  readonly setRosterShift: (
    request: StaffShiftsSet,
    operationId: string,
  ) => Promise<PreparedEffect>;
};

export const defineRosterTool =
  defineToolFamily<RosterToolServices>()("roster");
