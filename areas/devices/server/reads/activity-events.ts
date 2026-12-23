import type { Env } from "@kiji-kinetics/kernel/env";
import {
  NO_ACTIVITY_EVENTS,
  type ActivityEvent,
  type ActivityEventSource,
} from "@kiji-kinetics/operations/activity-events";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { listDeviceAlerts } from "../alerts";

/** An alarm of a device or a gateway: one event when it opens, one when it ends. */
export const deviceAlarmEvents: ActivityEventSource<Env> = {
  about: "the alarms of the devices",
  read: async ({ scope, member }, { from, to, limit, subject, personId }) => {
    if (
      !roleMayOperate(member.role) ||
      personId !== null ||
      (subject !== null && subject.type !== "device")
    )
      return NO_ACTIVITY_EVENTS;
    const alarms = await listDeviceAlerts(
      scope.database,
      scope.organisationId,
      {
        subjectId: subject?.id ?? null,
        start: from,
        end: to,
        limit: limit + 1,
      },
    );
    const events = alarms
      .flatMap(({ alertId, subjectId, kind, openedAt, closed }) => {
        const event = (state: "opened" | "closed", at: number) =>
          ({
            eventId: `${alertId}:${state}`,
            at,
            by: "device",
            personId: null,
            event: `device_alarm.${kind}.${state}`,
            subject: { type: "device", id: subjectId },
            readWith: "device_alarms_read",
            receiptId: null,
          }) satisfies ActivityEvent;
        return [
          event("opened", openedAt),
          ...(closed === null ? [] : [event("closed", closed.at)]),
        ];
      })
      .filter(({ at }) => at >= from && at < to)
      .sort((left, right) => right.at - left.at);
    return {
      events: events.slice(0, limit),
      more: events.length > limit || alarms.length > limit,
    };
  },
};
