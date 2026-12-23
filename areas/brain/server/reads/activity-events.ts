import type { Env } from "@kiji-kinetics/kernel/env";
import {
  NO_ACTIVITY_EVENTS,
  type ActivityEventSource,
} from "@kiji-kinetics/operations/activity-events";
import { chatScopeOf } from "@kiji-kinetics/operations/read-member";
import { readScheduleRunsDay } from "../case-execution/timeline";

/**
 * The runs of the agent schedules. A run whose job the member may not read is
 * not in the answer.
 */
export const scheduleRunEvents: ActivityEventSource<Env> = {
  about: "the runs of the schedules",
  read: async (context, { from, to, limit, subject, personId }) => {
    if (personId !== null || (subject !== null && subject.type !== "case"))
      return NO_ACTIVITY_EVENTS;
    const day = await readScheduleRunsDay(context.env, chatScopeOf(context), {
      from,
      to,
    });
    if (!day.ok) return null;
    const runs = day.value.runs.filter(
      (run) =>
        subject === null ||
        subject.id === null ||
        subject.id === run.case.caseId,
    );
    return {
      events: runs.slice(0, limit).map((run) => ({
        eventId: `${run.bindingId}:${run.windowKey}`,
        at: run.dispatchedAt,
        by: "schedule",
        personId: null,
        event: "schedule.ran",
        subject: { type: "case", id: run.case.caseId },
        readWith: "agent_work_steps_read",
        receiptId: null,
      })),
      more: runs.length > limit || day.value.truncated,
    };
  },
};
